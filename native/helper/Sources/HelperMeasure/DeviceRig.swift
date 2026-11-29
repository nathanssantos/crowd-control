import Foundation
import HelperClient
import HelperProtocol

struct CaptureStart {
    let ok: Bool
    let milliseconds: Double
    let error: String?
}

final class DeviceRig {
    let helper: HelperProcess
    let observer: HelperProcess
    let client: HelperClient
    let watcher: HelperClient
    let captureSocket: UnixStreamSocket
    private let byteLock = NSLock()
    private var capturedBytes = 0
    private var capturedSamples: [Float] = []
    private var carriedByte: UInt8?
    private var reading = true
    var checks: [JSONValue] = []
    var failures = 0

    init(binary: URL) throws {
        helper = HelperProcess(binary: binary, dataDirectory: HelperProcess.temporaryDataDirectory(label: "devices"))
        observer = HelperProcess(
            binary: binary, dataDirectory: HelperProcess.temporaryDataDirectory(label: "observer"),
            extraArguments: ["--test-mode"])
        try helper.start()
        try observer.start()
        client = try helper.connect()
        watcher = try observer.connect()
        captureSocket = try UnixStreamSocket(path: helper.capturePath)
        let socket = captureSocket
        Thread { [weak self] in
            while true {
                guard let data = socket.read(timeout: 0.05) else { return }
                guard let self else { return }
                self.byteLock.lock()
                let keepReading = self.reading
                self.capturedBytes += data.count
                var bytes = data
                if let carried = self.carriedByte {
                    bytes.insert(carried, at: bytes.startIndex)
                    self.carriedByte = nil
                }
                if bytes.count % 2 == 1 { self.carriedByte = bytes.removeLast() }
                self.capturedSamples += PCM.floats(fromInt16LittleEndian: bytes)
                self.byteLock.unlock()
                if !keepReading { return }
            }
        }.start()
    }

    func close() {
        byteLock.lock()
        reading = false
        byteLock.unlock()
        captureSocket.close()
        _ = try? client.send(CommandName.captureStop)
        _ = try? client.send(CommandName.playStop)
        helper.stop()
        observer.stop()
        helper.removeDataDirectory()
        observer.removeDataDirectory()
    }

    func record(_ name: String, _ ok: Bool, _ details: JSONValue) {
        if !ok { failures += 1 }
        let line: JSONValue = ["check": .string(name), "ok": .bool(ok), "details": details]
        checks.append(line)
        FileHandle.standardOutput.write(line.lineEncoded)
    }

    func captured(for seconds: Double) -> [Float] {
        byteLock.lock()
        let start = capturedSamples.count
        byteLock.unlock()
        usleep(useconds_t(seconds * 1_000_000))
        byteLock.lock()
        defer { byteLock.unlock() }
        return Array(capturedSamples[start...])
    }

    func observerSeesHelper() throws -> Bool {
        let processes = try watcher.send(CommandName.micUsers).unwrap()["processes"]?.arrayValue ?? []
        return processes.contains { $0["pid"]?.intValue == Int(helper.process.processIdentifier) }
    }

    func held() throws -> Bool {
        try client.send(CommandName.captureStatus).unwrap()["heldByThisProcess"]?.boolValue ?? false
    }

    func startCapture(voiceProcessing: Bool) throws -> CaptureStart {
        let started = uptimeNanoseconds()
        let reply = try client.send(CommandName.captureStart, ["voiceProcessing": .bool(voiceProcessing)], timeout: 10)
        return CaptureStart(
            ok: reply.failure == nil, milliseconds: Double(uptimeNanoseconds() - started) / 1e6,
            error: reply.failure?.message)
    }

    func playTone(seconds: Double, speech: String) throws -> UnixStreamSocket {
        let tone = SineTone(frequency: echoToneFrequency, amplitude: 0.05).samples(seconds: seconds, sampleRate: 24_000)
        return try PlaybackWriter.stream(
            tone, to: helper.playbackPath, header: PlaybackHeader(sampleRate: 24_000, speech: speech))
    }

    func play(seconds: Double, speech: String) throws -> UnixStreamSocket {
        let tone = SineTone(frequency: 440, amplitude: 0.02).samples(seconds: seconds, sampleRate: 24_000)
        return try PlaybackWriter.stream(
            tone, to: helper.playbackPath, header: PlaybackHeader(sampleRate: 24_000, speech: speech))
    }

    func playedMilliseconds(_ speech: String, timeout: Double) -> Double? {
        playback(speech, timeout: timeout).played
    }

    func playback(_ speech: String, timeout: Double) -> (played: Double?, gapMs: Double?) {
        guard
            let finished = try? client.waitForEvent(
                EventName.playFinished, timeout: timeout, matching: { $0.data["speech"]?.stringValue == speech })
        else { return (nil, nil) }
        let started = client.events(named: EventName.playStarted).last { $0.data["speech"]?.stringValue == speech }
        let played = finished.data["playedMs"]?.doubleValue
        guard let start = started?.data["outputStartUptimeNs"]?.doubleValue,
            let end = finished.data["outputEndUptimeNs"]?.doubleValue, let played
        else { return (played, nil) }
        return (played, (end - start) / 1e6 - played)
    }

    func maximumOutputLevel() -> Double {
        client.events(named: EventName.levels).compactMap { $0.data["output"]?.doubleValue }.max() ?? 0
    }
}
