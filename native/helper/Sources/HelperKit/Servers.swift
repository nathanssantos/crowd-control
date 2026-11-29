import Foundation
import HelperProtocol

final class ControlServer {
    typealias Reply = (Data) -> Void
    typealias Handler = (ControlRequest, @escaping Reply) -> Void

    private let listener: UnixSocketListener
    private let queue: DispatchQueue
    private var connections: [Int: StreamConnection] = [:]

    init(path: String, queue: DispatchQueue, handler: @escaping Handler) throws {
        self.queue = queue
        var accepted: ((Int32) -> Void)?
        listener = try UnixSocketListener(path: path, queue: queue) { descriptor in accepted?(descriptor) }
        accepted = { [weak self] descriptor in self?.accept(descriptor, handler: handler) }
    }

    private func accept(_ descriptor: Int32, handler: @escaping Handler) {
        var framer = LineFramer()
        var connection: StreamConnection?
        let created = StreamConnection(
            descriptor: descriptor,
            queue: queue,
            onData: { data in
                guard let connection else { return }
                for output in framer.append(data) {
                    switch output {
                    case .overflow:
                        connection.send(
                            ControlLine.failure(
                                id: .null,
                                failure: ControlFailure(
                                    code: ErrorCode.lineTooLong, message: "The line is longer than 1 MiB.")))
                    case .line(let line):
                        switch ControlRequest.parse(line: line) {
                        case .failure(let parseFailure):
                            connection.send(ControlLine.failure(id: parseFailure.id, failure: parseFailure.failure))
                        case .success(let request):
                            handler(request) { [weak connection] reply in connection?.send(reply) }
                        }
                    }
                }
            },
            onClose: { [weak self] in
                guard let self, let connection else { return }
                self.connections[connection.identifier] = nil
            }
        )
        connection = created
        connections[created.identifier] = created
    }

    func broadcast(_ line: Data) {
        queue.async { [weak self] in
            self?.connections.values.forEach { $0.send(line) }
        }
    }

    func stop() {
        listener.stop()
        connections.values.forEach { $0.close() }
    }
}

final class CaptureStreamServer {
    private let listener: UnixSocketListener
    private let lock = NSLock()
    private var clients: [Int: StreamConnection] = [:]

    init(path: String, queue: DispatchQueue) throws {
        var accepted: ((Int32) -> Void)?
        listener = try UnixSocketListener(path: path, queue: queue) { descriptor in accepted?(descriptor) }
        accepted = { [weak self] descriptor in self?.accept(descriptor, queue: queue) }
    }

    private func accept(_ descriptor: Int32, queue: DispatchQueue) {
        var connection: StreamConnection?
        let created = StreamConnection(
            descriptor: descriptor, queue: queue, onData: { _ in },
            onClose: { [weak self] in
                guard let self, let connection else { return }
                self.lock.lock()
                self.clients[connection.identifier] = nil
                self.lock.unlock()
            })
        connection = created
        lock.lock()
        clients[created.identifier] = created
        lock.unlock()
    }

    var clientCount: Int {
        lock.lock()
        defer { lock.unlock() }
        return clients.count
    }

    func broadcast(_ data: Data) {
        lock.lock()
        let snapshot = Array(clients.values)
        lock.unlock()
        snapshot.forEach { $0.send(data) }
    }

    func stop() {
        listener.stop()
        lock.lock()
        let snapshot = Array(clients.values)
        lock.unlock()
        snapshot.forEach { $0.close() }
    }
}

final class PlaybackStreamServer {
    struct Callbacks {
        var streamOpened: (PlaybackHeader) -> Void
        var samplesReceived: ([Float]) -> Void
        var streamClosed: () -> Void
        var refused: (String) -> Void
    }

    private struct ReceivedChunk {
        let data: Data
        let streamEnded: Bool
    }

    private let listener: UnixSocketListener
    private var active: StreamConnection?
    private var headerResolved = false
    private var pendingPrefix = Data()
    private var carriedByte: UInt8?

    init(path: String, queue: DispatchQueue, callbacks: Callbacks) throws {
        var accepted: ((Int32) -> Void)?
        listener = try UnixSocketListener(path: path, queue: queue) { descriptor in accepted?(descriptor) }
        accepted = { [weak self] descriptor in self?.accept(descriptor, queue: queue, callbacks: callbacks) }
    }

    private func accept(_ descriptor: Int32, queue: DispatchQueue, callbacks: Callbacks) {
        if let active, !active.isClosed {
            let refused = StreamConnection(descriptor: descriptor, queue: queue, onData: { _ in }, onClose: {})
            refused.close()
            callbacks.refused("busy")
            return
        }
        carriedByte = nil
        headerResolved = false
        pendingPrefix = Data()
        var connection: StreamConnection?
        let created = StreamConnection(
            descriptor: descriptor,
            queue: queue,
            onData: { [weak self] data in
                guard let self, let connection, self.active === connection else { return }
                self.receive(
                    ReceivedChunk(data: data, streamEnded: false), connection: connection, callbacks: callbacks)
            },
            onClose: { [weak self] in
                guard let self, let connection, self.active === connection else { return }
                if !self.headerResolved {
                    self.receive(
                        ReceivedChunk(data: Data(), streamEnded: true), connection: connection, callbacks: callbacks)
                }
                guard self.active === connection else { return }
                self.active = nil
                if self.headerResolved { callbacks.streamClosed() }
            }
        )
        connection = created
        active = created
    }

    private func receive(_ chunk: ReceivedChunk, connection: StreamConnection, callbacks: Callbacks) {
        guard !headerResolved else {
            callbacks.samplesReceived(decode(chunk.data))
            return
        }
        pendingPrefix.append(chunk.data)
        switch PlaybackHeader.detect(pendingPrefix, streamEnded: chunk.streamEnded) {
        case .needMoreBytes:
            return
        case .raw:
            headerResolved = true
            callbacks.streamOpened(PlaybackHeader())
            callbacks.samplesReceived(decode(pendingPrefix))
        case .header(let header, let consumed):
            headerResolved = true
            callbacks.streamOpened(header)
            callbacks.samplesReceived(decode(pendingPrefix.subdata(in: consumed..<pendingPrefix.count)))
        case .invalid(let reason):
            FileHandle.standardError.write(Data("crowd-control-helper: playback header refused: \(reason)\n".utf8))
            active = nil
            connection.close()
            callbacks.refused("invalidHeader")
        }
        pendingPrefix = Data()
    }

    private func decode(_ data: Data) -> [Float] {
        var bytes = data
        if let carried = carriedByte {
            bytes.insert(carried, at: bytes.startIndex)
            carriedByte = nil
        }
        if bytes.count % 2 == 1 {
            carriedByte = bytes.last
            bytes.removeLast()
        }
        return PCM.floats(fromInt16LittleEndian: bytes)
    }

    func dropActiveStream() -> Bool {
        guard let active else { return false }
        self.active = nil
        active.close()
        return true
    }

    var hasActiveStream: Bool { active.map { !$0.isClosed } ?? false }

    func stop() {
        listener.stop()
        active?.close()
    }
}
