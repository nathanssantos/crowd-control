import Darwin
import Foundation

public struct SocketError: Error, CustomStringConvertible {
    public let description: String

    static func system(_ call: String) -> SocketError {
        SocketError(description: "\(call) failed: \(String(cString: strerror(errno)))")
    }
}

func makeUnixAddress(_ path: String) throws -> sockaddr_un {
    var address = sockaddr_un()
    address.sun_family = sa_family_t(AF_UNIX)
    let bytes = Array(path.utf8)
    let capacity = MemoryLayout.size(ofValue: address.sun_path)
    guard bytes.count < capacity else {
        throw SocketError(description: "socket path is \(bytes.count) bytes; the limit is \(capacity - 1): \(path)")
    }
    withUnsafeMutableBytes(of: &address.sun_path) { raw in
        raw.copyBytes(from: bytes)
    }
    address.sun_len = UInt8(MemoryLayout<sockaddr_un>.size)
    return address
}

func setNonBlocking(_ descriptor: Int32) {
    let flags = fcntl(descriptor, F_GETFL)
    _ = fcntl(descriptor, F_SETFL, flags | O_NONBLOCK)
}

func disableSigpipe(_ descriptor: Int32) {
    var enabled: Int32 = 1
    _ = setsockopt(descriptor, SOL_SOCKET, SO_NOSIGPIPE, &enabled, socklen_t(MemoryLayout<Int32>.size))
}

final class UnixSocketListener {
    let path: String
    private let source: DispatchSourceRead

    init(path: String, queue: DispatchQueue, onAccept: @escaping (Int32) -> Void) throws {
        self.path = path
        var address = try makeUnixAddress(path)
        unlink(path)
        let descriptor = socket(AF_UNIX, SOCK_STREAM, 0)
        guard descriptor >= 0 else { throw SocketError.system("socket") }
        let bound = withUnsafePointer(to: &address) { pointer in
            pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                bind(descriptor, $0, socklen_t(MemoryLayout<sockaddr_un>.size))
            }
        }
        guard bound == 0 else {
            let failure = SocketError.system("bind \(path)")
            Darwin.close(descriptor)
            throw failure
        }
        chmod(path, 0o600)
        guard listen(descriptor, 16) == 0 else {
            let failure = SocketError.system("listen")
            Darwin.close(descriptor)
            throw failure
        }
        setNonBlocking(descriptor)
        source = DispatchSource.makeReadSource(fileDescriptor: descriptor, queue: queue)
        source.setEventHandler {
            while true {
                let client = accept(descriptor, nil, nil)
                if client < 0 { break }
                setNonBlocking(client)
                disableSigpipe(client)
                onAccept(client)
            }
        }
        source.setCancelHandler { Darwin.close(descriptor) }
        source.resume()
    }

    func stop() {
        source.cancel()
        unlink(path)
    }
}

final class StreamConnection {
    private static let writeStallLimitMilliseconds: Int32 = 2000
    private static var nextIdentifier = 0
    private static let identifierLock = NSLock()

    let identifier: Int
    private let descriptor: Int32
    private let readSource: DispatchSourceRead
    private let writeQueue: DispatchQueue
    private let lock = NSLock()
    private var closed = false

    init(descriptor: Int32, queue: DispatchQueue, onData: @escaping (Data) -> Void, onClose: @escaping () -> Void) {
        StreamConnection.identifierLock.lock()
        StreamConnection.nextIdentifier += 1
        identifier = StreamConnection.nextIdentifier
        StreamConnection.identifierLock.unlock()
        self.descriptor = descriptor
        writeQueue = DispatchQueue(label: "crowd-control.helper.write.\(identifier)")
        readSource = DispatchSource.makeReadSource(fileDescriptor: descriptor, queue: queue)
        let writeQueue = self.writeQueue
        readSource.setEventHandler { [weak self] in
            guard let self else { return }
            var buffer = [UInt8](repeating: 0, count: 65_536)
            while true {
                let count = read(descriptor, &buffer, buffer.count)
                if count > 0 {
                    onData(Data(buffer[0..<count]))
                    continue
                }
                if count < 0, errno == EAGAIN || errno == EINTR { break }
                self.close()
                break
            }
        }
        readSource.setCancelHandler {
            writeQueue.async { Darwin.close(descriptor) }
            queue.async { onClose() }
        }
        readSource.resume()
    }

    var isClosed: Bool {
        lock.lock()
        defer { lock.unlock() }
        return closed
    }

    func send(_ data: Data) {
        writeQueue.async { [weak self] in self?.writeAll(data) }
    }

    func close() {
        lock.lock()
        let wasClosed = closed
        closed = true
        lock.unlock()
        if !wasClosed { readSource.cancel() }
    }

    private func writeAll(_ data: Data) {
        guard !isClosed else { return }
        var failed = false
        data.withUnsafeBytes { raw in
            guard let base = raw.baseAddress else { return }
            var offset = 0
            while offset < raw.count {
                let written = write(descriptor, base + offset, raw.count - offset)
                if written > 0 {
                    offset += written
                    continue
                }
                if written < 0, errno == EINTR { continue }
                if written < 0, errno == EAGAIN {
                    var poller = pollfd(fd: descriptor, events: Int16(POLLOUT), revents: 0)
                    if poll(&poller, 1, StreamConnection.writeStallLimitMilliseconds) > 0 { continue }
                }
                failed = true
                return
            }
        }
        if failed { close() }
    }
}
