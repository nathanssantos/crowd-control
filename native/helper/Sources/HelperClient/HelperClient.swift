import Darwin
import Foundation
import HelperProtocol

public struct ClientError: Error, CustomStringConvertible {
    public let description: String
    public init(_ description: String) { self.description = description }
}

public struct ControlReply: Sendable {
    public let id: JSONValue
    public let result: Result<JSONValue, ControlFailure>
    public let receivedAtUptimeNanoseconds: UInt64

    public var value: JSONValue? {
        if case .success(let value) = result { return value }
        return nil
    }

    public var failure: ControlFailure? {
        if case .failure(let failure) = result { return failure }
        return nil
    }

    @discardableResult
    public func unwrap() throws -> JSONValue {
        switch result {
        case .success(let value): return value
        case .failure(let failure): throw ClientError("\(failure.code): \(failure.message)")
        }
    }
}

public struct ControlEvent: Sendable {
    public let name: String
    public let uptimeNanoseconds: UInt64
    public let data: JSONValue
    public let receivedAtUptimeNanoseconds: UInt64
}

public final class UnixStreamSocket {
    public let descriptor: Int32
    private let lock = NSLock()
    private var closed = false

    public init(path: String, timeout: TimeInterval = 5) throws {
        let deadline = Date().addingTimeInterval(timeout)
        while true {
            let candidate = socket(AF_UNIX, SOCK_STREAM, 0)
            guard candidate >= 0 else { throw ClientError("socket failed") }
            var enabled: Int32 = 1
            setsockopt(candidate, SOL_SOCKET, SO_NOSIGPIPE, &enabled, socklen_t(MemoryLayout<Int32>.size))
            var address = sockaddr_un()
            address.sun_family = sa_family_t(AF_UNIX)
            let bytes = Array(path.utf8)
            guard bytes.count < MemoryLayout.size(ofValue: address.sun_path) else {
                throw ClientError("socket path too long: \(path)")
            }
            withUnsafeMutableBytes(of: &address.sun_path) { $0.copyBytes(from: bytes) }
            let connected = withUnsafePointer(to: &address) { pointer in
                pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                    connect(candidate, $0, socklen_t(MemoryLayout<sockaddr_un>.size))
                }
            }
            if connected == 0 {
                descriptor = candidate
                return
            }
            Darwin.close(candidate)
            guard Date() < deadline else { throw ClientError("cannot connect to \(path)") }
            usleep(20_000)
        }
    }

    public func write(_ data: Data) throws {
        try data.withUnsafeBytes { raw in
            guard let base = raw.baseAddress else { return }
            var offset = 0
            while offset < raw.count {
                let written = Darwin.write(descriptor, base + offset, raw.count - offset)
                if written < 0, errno == EINTR { continue }
                guard written > 0 else { throw ClientError("write failed: \(String(cString: strerror(errno)))") }
                offset += written
            }
        }
    }

    public func read(maximum: Int = 65_536, timeout: TimeInterval) -> Data? {
        var poller = pollfd(fd: descriptor, events: Int16(POLLIN), revents: 0)
        let ready = poll(&poller, 1, Int32(timeout * 1000))
        guard ready > 0 else { return Data() }
        var buffer = [UInt8](repeating: 0, count: maximum)
        let count = Darwin.read(descriptor, &buffer, maximum)
        guard count > 0 else { return nil }
        return Data(buffer[0..<count])
    }

    public func shutdownWriting() {
        Darwin.shutdown(descriptor, SHUT_WR)
    }

    public func close() {
        lock.lock()
        defer { lock.unlock() }
        guard !closed else { return }
        closed = true
        Darwin.close(descriptor)
    }

    deinit { close() }
}

public final class HelperClient {
    private let socket: UnixStreamSocket
    private let condition = NSCondition()
    private var replies: [JSONValue: ControlReply] = [:]
    private var events: [ControlEvent] = []
    private var nextIdentifier = 0
    private var connectionOpen = true

    public init(controlPath: String, timeout: TimeInterval = 5) throws {
        socket = try UnixStreamSocket(path: controlPath, timeout: timeout)
        let socket = self.socket
        let thread = Thread { [weak self] in
            var framer = LineFramer()
            while true {
                guard let data = socket.read(timeout: 0.5) else { break }
                guard let self else { return }
                if data.isEmpty { continue }
                self.ingest(framer.append(data))
            }
            self?.markClosed()
        }
        thread.start()
    }

    deinit { socket.close() }

    public func close() {
        socket.shutdownWriting()
    }

    @discardableResult
    public func send(_ command: String, _ params: [String: JSONValue] = [:], timeout: TimeInterval = 5) throws
        -> ControlReply
    {
        condition.lock()
        nextIdentifier += 1
        let id = JSONValue.string("c\(nextIdentifier)")
        condition.unlock()
        try socket.write(ControlRequest(id: id, command: command, params: params).line)
        return try waitForReply(id: id, timeout: timeout)
    }

    public func sendRawLine(_ line: String) throws {
        try socket.write(Data((line + "\n").utf8))
    }

    public func waitForReply(id: JSONValue, timeout: TimeInterval) throws -> ControlReply {
        let deadline = Date().addingTimeInterval(timeout)
        condition.lock()
        defer { condition.unlock() }
        while replies[id] == nil {
            guard connectionOpen, condition.wait(until: deadline) || replies[id] != nil else {
                throw ClientError("no reply to \(id) within \(timeout) s")
            }
        }
        return replies.removeValue(forKey: id)!
    }

    public func waitForEvent(_ name: String, timeout: TimeInterval, matching: (ControlEvent) -> Bool = { _ in true })
        throws -> ControlEvent
    {
        let deadline = Date().addingTimeInterval(timeout)
        condition.lock()
        defer { condition.unlock() }
        while true {
            if let index = events.firstIndex(where: { $0.name == name && matching($0) }) {
                return events.remove(at: index)
            }
            guard connectionOpen, condition.wait(until: deadline) else {
                throw ClientError("no '\(name)' event within \(timeout) s")
            }
        }
    }

    public func events(named name: String) -> [ControlEvent] {
        condition.lock()
        defer { condition.unlock() }
        return events.filter { $0.name == name }
    }

    public func discardEvents() {
        condition.lock()
        events.removeAll()
        condition.unlock()
    }

    public func waitUntilClosed(timeout: TimeInterval) -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        condition.lock()
        defer { condition.unlock() }
        while connectionOpen {
            guard condition.wait(until: deadline) else { return false }
        }
        return true
    }

    private func ingest(_ outputs: [LineFramer.Output]) {
        let receivedAt = uptimeNanoseconds()
        condition.lock()
        defer { condition.unlock() }
        for output in outputs {
            guard case .line(let line) = output, let inbound = ControlInbound.parse(line: line) else { continue }
            switch inbound {
            case .response(let id, let result):
                replies[id] = ControlReply(id: id, result: result, receivedAtUptimeNanoseconds: receivedAt)
            case .event(let name, let uptime, let payload):
                events.append(
                    ControlEvent(
                        name: name, uptimeNanoseconds: uptime, data: payload, receivedAtUptimeNanoseconds: receivedAt))
                if events.count > 10_000 { events.removeFirst(events.count - 10_000) }
            }
        }
        condition.broadcast()
    }

    private func markClosed() {
        condition.lock()
        connectionOpen = false
        condition.broadcast()
        condition.unlock()
    }
}

public final class CaptureReader {
    public private(set) var data = Data()
    public private(set) var arrivals: [(byteOffset: Int, uptimeNanoseconds: UInt64)] = []
    private let socket: UnixStreamSocket

    public init(path: String) throws {
        socket = try UnixStreamSocket(path: path)
    }

    public func read(for seconds: TimeInterval, until enough: (Data) -> Bool = { _ in false }) {
        let deadline = Date().addingTimeInterval(seconds)
        while Date() < deadline {
            guard let chunk = socket.read(timeout: 0.05) else { return }
            if chunk.isEmpty { continue }
            arrivals.append((data.count, uptimeNanoseconds()))
            data.append(chunk)
            if enough(data) { return }
        }
    }

    public func arrivalUptime(ofByte offset: Int) -> UInt64? {
        arrivals.last(where: { $0.byteOffset <= offset })?.uptimeNanoseconds
    }

    public func close() {
        socket.close()
    }
}

public final class HelperProcess {
    public let dataDirectory: URL
    public let process = Process()
    public let logURL: URL

    public init(binary: URL, dataDirectory: URL, extraArguments: [String] = []) {
        self.dataDirectory = dataDirectory
        logURL = dataDirectory.appendingPathComponent("helper.log")
        process.executableURL = binary
        process.arguments = ["--data-dir", dataDirectory.path] + extraArguments
    }

    public var controlPath: String { dataDirectory.appendingPathComponent("control.sock").path }
    public var capturePath: String { dataDirectory.appendingPathComponent("capture.sock").path }
    public var playbackPath: String { dataDirectory.appendingPathComponent("playback.sock").path }

    public func start() throws {
        try FileManager.default.createDirectory(at: dataDirectory, withIntermediateDirectories: true)
        FileManager.default.createFile(atPath: logURL.path, contents: nil)
        let log = try FileHandle(forWritingTo: logURL)
        process.standardOutput = log
        process.standardError = log
        try process.run()
    }

    public func connect(timeout: TimeInterval = 10) throws -> HelperClient {
        let deadline = Date().addingTimeInterval(timeout)
        while !FileManager.default.fileExists(atPath: playbackPath) {
            guard process.isRunning else { throw ClientError("helper exited early: \(log)") }
            guard Date() < deadline else { throw ClientError("sockets never appeared: \(log)") }
            usleep(20_000)
        }
        return try HelperClient(controlPath: controlPath, timeout: timeout)
    }

    public var log: String { (try? String(contentsOf: logURL, encoding: .utf8)) ?? "" }

    public func waitForExit(timeout: TimeInterval) -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while process.isRunning, Date() < deadline { usleep(20_000) }
        return !process.isRunning
    }

    public func stop() {
        guard process.isRunning else { return }
        process.terminate()
        if !waitForExit(timeout: 3) { kill(process.processIdentifier, SIGKILL) }
    }

    public func removeDataDirectory() {
        try? FileManager.default.removeItem(at: dataDirectory)
    }

    public static func temporaryDataDirectory(label: String) -> URL {
        let base = URL(fileURLWithPath: NSTemporaryDirectory(), isDirectory: true)
        let name = "cch-\(label.prefix(8))-\(UUID().uuidString.prefix(8))"
        let candidate = base.appendingPathComponent(name, isDirectory: true)
        if candidate.appendingPathComponent("playback.sock").path.utf8.count < 100 { return candidate }
        return URL(fileURLWithPath: "/tmp", isDirectory: true).appendingPathComponent(name, isDirectory: true)
    }

    public static func locateBinary(packageRoot: URL) -> URL {
        if let override = ProcessInfo.processInfo.environment["CROWD_CONTROL_HELPER_BINARY"] {
            return URL(fileURLWithPath: override)
        }
        return packageRoot.appendingPathComponent(".build/debug/crowd-control-helper")
    }
}

public enum Goertzel {
    public static func amplitude(of frequency: Double, in samples: ArraySlice<Float>, sampleRate: Double) -> Double {
        let omega = 2 * Double.pi * frequency / sampleRate
        let coefficient = 2 * cos(omega)
        var previous = 0.0
        var beforePrevious = 0.0
        for sample in samples {
            let current = Double(sample) + coefficient * previous - beforePrevious
            beforePrevious = previous
            previous = current
        }
        let power = previous * previous + beforePrevious * beforePrevious - coefficient * previous * beforePrevious
        return 2 * power.squareRoot() / Double(max(1, samples.count))
    }
}

public enum PlaybackWriter {
    public static func stream(
        _ samples: [Float], to path: String, header: PlaybackHeader? = nil, closeWhenDone: Bool = true
    ) throws -> UnixStreamSocket {
        let socket = try UnixStreamSocket(path: path)
        if let header { try socket.write(header.line) }
        try socket.write(PCM.int16LittleEndianData(from: samples))
        if closeWhenDone { socket.shutdownWriting() }
        return socket
    }
}
