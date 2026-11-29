import Foundation
import HelperClient
import HelperProtocol

struct MeasureOptions {
    var binary: URL
    var runs = 20
    var captureRuns = 10
    var output: URL?
    var dataDirectory: URL?
    var voiceProcessing = false
    var duckingLevel = "min"
    var advancedDucking = true
    var seconds = 8.0
    var play: URL?
    var captureFile: URL?
    var framesOutput: URL?

    static func parse(_ arguments: [String]) -> MeasureOptions {
        var options = MeasureOptions(binary: URL(fileURLWithPath: ".build/release/crowd-control-helper"))
        var remaining = arguments[...]
        while let argument = remaining.popFirst() {
            switch argument {
            case "--binary": options.binary = URL(fileURLWithPath: remaining.popFirst() ?? "")
            case "--runs": options.runs = Int(remaining.popFirst() ?? "") ?? options.runs
            case "--capture-runs": options.captureRuns = Int(remaining.popFirst() ?? "") ?? options.captureRuns
            case "--out": options.output = URL(fileURLWithPath: remaining.popFirst() ?? "")
            case "--data-dir":
                options.dataDirectory = URL(fileURLWithPath: remaining.popFirst() ?? "", isDirectory: true)
            case "--voice-processing": options.voiceProcessing = remaining.popFirst() == "on"
            case "--ducking-level": options.duckingLevel = remaining.popFirst() ?? options.duckingLevel
            case "--advanced-ducking": options.advancedDucking = remaining.popFirst() != "off"
            case "--seconds": options.seconds = Double(remaining.popFirst() ?? "") ?? options.seconds
            case "--play": options.play = URL(fileURLWithPath: remaining.popFirst() ?? "")
            case "--capture-file": options.captureFile = URL(fileURLWithPath: remaining.popFirst() ?? "")
            case "--frames-out": options.framesOutput = URL(fileURLWithPath: remaining.popFirst() ?? "")
            default:
                FileHandle.standardError.write(Data("unknown argument \(argument)\n".utf8))
                exit(64)
            }
        }
        return options
    }
}

func summary(_ values: [Double]) -> JSONValue {
    let sorted = values.sorted()
    guard !sorted.isEmpty else { return .null }
    let middle = sorted.count / 2
    let median = sorted.count % 2 == 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle]
    return [
        "count": .number(sorted.count),
        "min": .number(sorted.first!),
        "median": .number(median),
        "max": .number(sorted.last!),
        "values": .array(values.map(JSONValue.number)),
    ]
}

func measureStopLatency(_ options: MeasureOptions) throws -> JSONValue {
    let directory = HelperProcess.temporaryDataDirectory(label: "stop")
    let helper = HelperProcess(binary: options.binary, dataDirectory: directory, extraArguments: ["--test-mode"])
    try helper.start()
    defer {
        helper.stop()
        helper.removeDataDirectory()
    }
    let client = try helper.connect()
    let tone = Signal.tone(frequency: 440, amplitude: 0.5, seconds: 3, sampleRate: StreamFormat.sampleRate)
    var silenced: [Double] = []
    var roundTrips: [Double] = []
    for _ in 0..<options.runs {
        client.discardEvents()
        let writer = try PlaybackWriter.stream(tone, to: helper.playbackPath, closeWhenDone: false)
        _ = try client.waitForEvent(EventName.playStarted, timeout: 3)
        usleep(300_000)
        let sentAt = uptimeNanoseconds()
        let reply = try client.send(CommandName.playStop).unwrap()
        roundTrips.append(Double(uptimeNanoseconds() - sentAt) / 1e6)
        guard reply["method"]?.stringValue == "observedRenderedSilence",
            let value = reply["silencedAfterMs"]?.doubleValue
        else {
            throw ClientError("unexpected play.stop reply: \(reply)")
        }
        silenced.append(value)
        writer.close()
        usleep(150_000)
    }
    return ["silencedAfterMs": summary(silenced), "commandRoundTripMs": summary(roundTrips)]
}

func measureCaptureDelay(_ options: MeasureOptions) throws -> JSONValue {
    let directory = HelperProcess.temporaryDataDirectory(label: "capture")
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let onsetSeconds = 0.4
    let sampleRate = 48_000
    let samples =
        Signal.silence(seconds: onsetSeconds, sampleRate: sampleRate, channels: 2)
        + Signal.tone(frequency: 1000, amplitude: 0.5, seconds: 0.3, sampleRate: sampleRate, channels: 2)
    let wav = directory.appendingPathComponent("onset.wav")
    try WAVAudio(sampleRate: sampleRate, channels: 2, interleavedSamples: samples).encodedInt16().write(to: wav)
    let helper = HelperProcess(
        binary: options.binary, dataDirectory: directory, extraArguments: ["--test-mode", "--capture-file", wav.path])
    try helper.start()
    defer {
        helper.stop()
        helper.removeDataDirectory()
    }
    let client = try helper.connect()
    var delays: [Double] = []
    var pipelineDelays: [Double] = []
    let chunkFrames = 1024.0
    let onsetFrame = onsetSeconds * Double(sampleRate)
    let chunkEndSeconds = (onsetFrame / chunkFrames).rounded(.up) * chunkFrames / Double(sampleRate)
    for _ in 0..<options.captureRuns {
        let reader = try CaptureReader(path: helper.capturePath)
        let started = try client.send(CommandName.captureStart).unwrap()
        guard let startedAt = started["startedAtUptimeNs"]?.doubleValue else { throw ClientError("no start time") }
        reader.read(for: 2) { data in ToneDetectorIndex.firstLoud(in: data) != nil }
        guard let index = ToneDetectorIndex.firstLoud(in: reader.data),
            let arrival = reader.arrivalUptime(ofByte: index * 2)
        else {
            throw ClientError("tone never arrived")
        }
        let expected = startedAt + onsetSeconds * 1e9
        delays.append((Double(arrival) - expected) / 1e6)
        pipelineDelays.append((Double(arrival) - (startedAt + chunkEndSeconds * 1e9)) / 1e6)
        try client.send(CommandName.captureStop).unwrap()
        reader.close()
        usleep(100_000)
    }
    return [
        "delayMs": summary(delays),
        "delayAfterChunkFilledMs": summary(pipelineDelays),
        "onsetInsideChunkMs": .number((chunkEndSeconds - onsetSeconds) * 1000),
        "source": "WAV 48 kHz stereo int16, chunks of 1024 frames (21.3 ms), converted to 16 kHz mono s16le",
    ]
}

enum ToneDetectorIndex {
    static func firstLoud(in data: Data) -> Int? {
        PCM.floats(fromInt16LittleEndian: data).firstIndex { abs($0) >= 0.1 }
    }
}

func measureMicrophoneUsers(_ options: MeasureOptions) throws -> JSONValue {
    let directory = HelperProcess.temporaryDataDirectory(label: "users")
    let helper = HelperProcess(binary: options.binary, dataDirectory: directory, extraArguments: ["--test-mode"])
    try helper.start()
    defer {
        helper.stop()
        helper.removeDataDirectory()
    }
    return try helper.connect().send(CommandName.micUsers).unwrap()
}

func withSinkHelper<Value>(
    _ options: MeasureOptions, label: String, _ body: (HelperProcess, HelperClient, URL) throws -> Value
) throws -> Value {
    let directory = HelperProcess.temporaryDataDirectory(label: label)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let sink = directory.appendingPathComponent("out.wav")
    let helper = HelperProcess(
        binary: options.binary, dataDirectory: directory, extraArguments: ["--test-mode", "--playback-sink", sink.path])
    try helper.start()
    defer {
        helper.stop()
        helper.removeDataDirectory()
    }
    return try body(helper, try helper.connect(), sink)
}

func playAndWait(_ client: HelperClient, _ helper: HelperProcess, samples: [Float], rate: Int, speech: String) throws
    -> (started: ControlEvent, finished: ControlEvent)
{
    let writer = try PlaybackWriter.stream(
        samples, to: helper.playbackPath, header: PlaybackHeader(sampleRate: rate, speech: speech))
    defer { writer.close() }
    let started = try client.waitForEvent(EventName.playStarted, timeout: 5) {
        $0.data["speech"]?.stringValue == speech
    }
    let finished = try client.waitForEvent(EventName.playFinished, timeout: 10) {
        $0.data["speech"]?.stringValue == speech
    }
    return (started, finished)
}

func measureBand(_ options: MeasureOptions) throws -> JSONValue {
    try withSinkHelper(options, label: "band") { helper, client, sink in
        var rows: [JSONValue] = []
        var index = 0
        for (rate, frequencies) in [
            (16_000, [1_000.0, 4_000, 6_000, 7_000, 7_500]), (24_000, [1_000.0, 4_000, 8_000, 10_000, 11_000, 11_500]),
        ] {
            for frequency in frequencies {
                index += 1
                let tone = Signal.tone(frequency: frequency, amplitude: 0.5, seconds: 0.5, sampleRate: rate)
                let (started, _) = try playAndWait(client, helper, samples: tone, rate: rate, speech: "band-\(index)")
                let rendered = try WAVAudio.parse(Data(contentsOf: sink))
                guard let start = started.data["offlineSinkFrame"]?.intValue else { throw ClientError("no sink frame") }
                let window = rendered.interleavedSamples[(start + 4_800)..<(start + 19_200)]
                let amplitude = Goertzel.amplitude(of: frequency, in: window, sampleRate: 48_000)
                rows.append([
                    "streamRate": .number(rate), "frequencyHz": .number(frequency),
                    "gainDb": .number(20 * log10(amplitude / 0.5)),
                ])
            }
        }
        return .array(rows)
    }
}

func measureTimeline(_ options: MeasureOptions) throws -> JSONValue {
    try withSinkHelper(options, label: "timeline") { helper, client, sink in
        var resamplerDelay: [String: [Double]] = ["16000": [], "24000": []]
        var eventDelay: [Double] = []
        var durationError: [Double] = []
        for run in 0..<options.runs {
            let rate = run % 2 == 0 ? 16_000 : 24_000
            let tone = Signal.tone(frequency: 440, amplitude: 0.5, seconds: 0.4, sampleRate: rate)
            let (started, finished) = try playAndWait(
                client, helper, samples: tone, rate: rate, speech: "timeline-\(run)")
            let rendered = try WAVAudio.parse(Data(contentsOf: sink))
            guard let startFrame = started.data["offlineSinkFrame"]?.intValue,
                let start = started.data["outputStartUptimeNs"]?.doubleValue,
                let end = finished.data["outputEndUptimeNs"]?.doubleValue,
                let firstLoud = rendered.interleavedSamples[startFrame...].firstIndex(where: { abs($0) > 0.01 })
            else { throw ClientError("incomplete timeline") }
            resamplerDelay[String(rate)]?.append(Double(firstLoud - startFrame) / 48.0)
            eventDelay.append((Double(started.receivedAtUptimeNanoseconds) - start) / 1e6)
            durationError.append((end - start) / 1e6 - 400)
            usleep(50_000)
        }
        return [
            "firstSoundAfterStartMs16k": summary(resamplerDelay["16000"] ?? []),
            "firstSoundAfterStartMs24k": summary(resamplerDelay["24000"] ?? []),
            "eventArrivesAfterOutputStartMs": summary(eventDelay),
            "durationErrorMs": summary(durationError),
        ]
    }
}

func loopback(_ options: MeasureOptions) throws -> JSONValue {
    let (client, directory) = try runningHelper(options)
    let reader = try CaptureReader(path: directory.appendingPathComponent("capture.sock").path)
    defer { reader.close() }
    try client.send(CommandName.captureStart, ["voiceProcessing": .bool(options.voiceProcessing)]).unwrap()
    defer { _ = try? client.send(CommandName.captureStop) }
    reader.read(for: 1.0)
    let clickOffsetSeconds = 0.3
    var click = Signal.silence(seconds: clickOffsetSeconds, sampleRate: 24_000)
    click += Signal.tone(frequency: 2_000, amplitude: 0.5, seconds: 0.01, sampleRate: 24_000)
    click += Signal.silence(seconds: 0.7, sampleRate: 24_000)
    client.discardEvents()
    let writer = try PlaybackWriter.stream(
        click, to: directory.appendingPathComponent("playback.sock").path,
        header: PlaybackHeader(sampleRate: 24_000, speech: "loopback"))
    defer { writer.close() }
    var started: ControlEvent?
    let deadline = Date().addingTimeInterval(5)
    while Date() < deadline, client.events(named: EventName.playFinished).isEmpty {
        reader.read(for: 0.02)
        if started == nil { started = client.events(named: EventName.playStarted).first }
    }
    reader.read(for: 0.3)
    let clocks = client.events(named: EventName.captureClock)
    let baseline = PCM.rootMeanSquare(
        PCM.floats(fromInt16LittleEndian: reader.data.prefix(StreamFormat.bytes(forMilliseconds: 800))))
    let samples = PCM.floats(fromInt16LittleEndian: reader.data)
    let threshold = Float(max(0.05, baseline * 8))
    guard let started,
        let outputStart = started.data["outputStartUptimeNs"]?.doubleValue,
        let outputLatency = started.data["outputLatencyNs"]?.doubleValue,
        let clock = clocks.last,
        let clockFrame = clock.data["frame"]?.doubleValue,
        let clockUptime = clock.data["uptimeNs"]?.doubleValue,
        let inputLatency = clock.data["inputLatencyNs"]?.doubleValue
    else { throw ClientError("the playback or the capture clock did not arrive") }
    let expectedClickNs = outputStart + clickOffsetSeconds * 1e9
    let searchFrom = max(0, Int(clockFrame + (expectedClickNs - clockUptime) / 1e9 * 16_000) - 1_600)
    guard searchFrom < samples.count, let heard = samples[searchFrom...].firstIndex(where: { abs($0) >= threshold })
    else {
        return ["found": false, "thresholdDbfs": .number(PCM.decibelsFullScale(rootMeanSquare: Double(threshold)))]
    }
    let heardAtNs = clockUptime + (Double(heard) - clockFrame) / 16_000 * 1e9
    let measured = (heardAtNs - expectedClickNs) / 1e6
    let estimated = (outputLatency + inputLatency) / 1e6
    return [
        "found": true,
        "voiceProcessing": .bool(options.voiceProcessing),
        "measuredSpeakerToCaptureMs": .number(measured),
        "estimatedOutputPlusInputLatencyMs": .number(estimated),
        "estimateErrorMs": .number(estimated - measured),
        "outputClock": started.data["clock"] ?? .null,
    ]
}

func runningHelper(_ options: MeasureOptions) throws -> (client: HelperClient, directory: URL) {
    guard let directory = options.dataDirectory else { throw ClientError("--data-dir of a running helper is required") }
    return (try HelperClient(controlPath: directory.appendingPathComponent("control.sock").path), directory)
}

func echoReturn(_ options: MeasureOptions) throws -> JSONValue {
    let (client, directory) = try runningHelper(options)
    let reader = try CaptureReader(path: directory.appendingPathComponent("capture.sock").path)
    defer { reader.close() }
    try client.send(CommandName.captureStart, ["voiceProcessing": .bool(options.voiceProcessing)]).unwrap()
    defer { _ = try? client.send(CommandName.captureStop) }
    reader.read(for: 1.5)
    let baselineBytes = reader.data.count
    let played = (0..<3).flatMap { _ in
        Signal.tone(frequency: 440, amplitude: 0.3, seconds: 0.5, sampleRate: StreamFormat.sampleRate)
            + Signal.tone(frequency: 880, amplitude: 0.3, seconds: 0.5, sampleRate: StreamFormat.sampleRate)
    }
    client.discardEvents()
    let writer = try PlaybackWriter.stream(played, to: directory.appendingPathComponent("playback.sock").path)
    defer { writer.close() }
    var startBytes: Int?
    var endBytes: Int?
    let deadline = Date().addingTimeInterval(15)
    while endBytes == nil, Date() < deadline {
        reader.read(for: 0.02)
        if startBytes == nil, !client.events(named: EventName.playStarted).isEmpty { startBytes = reader.data.count }
        if startBytes != nil, !client.events(named: EventName.playFinished).isEmpty { endBytes = reader.data.count }
    }
    guard let playbackStartBytes = startBytes, let playbackEndBytes = endBytes, playbackEndBytes > playbackStartBytes
    else {
        throw ClientError("playback did not start and finish while capturing")
    }
    reader.read(for: 0.3)
    let baseline = PCM.rootMeanSquare(
        PCM.floats(
            fromInt16LittleEndian: reader.data.subdata(
                in: StreamFormat.bytes(
                    forMilliseconds: 300)..<max(StreamFormat.bytes(forMilliseconds: 300), baselineBytes))))
    let during = PCM.rootMeanSquare(
        PCM.floats(fromInt16LittleEndian: reader.data.subdata(in: playbackStartBytes..<playbackEndBytes)))
    let playedLevel = PCM.rootMeanSquare(played)
    return [
        "voiceProcessing": .bool(options.voiceProcessing),
        "playedDbfs": .number(PCM.decibelsFullScale(rootMeanSquare: playedLevel)),
        "capturedBaselineDbfs": .number(PCM.decibelsFullScale(rootMeanSquare: baseline)),
        "capturedDuringPlaybackDbfs": .number(PCM.decibelsFullScale(rootMeanSquare: during)),
        "echoReturnDb": .number(
            PCM.decibelsFullScale(rootMeanSquare: during) - PCM.decibelsFullScale(rootMeanSquare: playedLevel)),
        "aboveBaselineDb": .number(
            PCM.decibelsFullScale(rootMeanSquare: during) - PCM.decibelsFullScale(rootMeanSquare: baseline)),
    ]
}

func listenFor(_ options: MeasureOptions) throws -> JSONValue {
    let (client, _) = try runningHelper(options)
    let started = try client.send(
        CommandName.captureStart,
        [
            "voiceProcessing": .bool(options.voiceProcessing),
            "otherAudioDuckingLevel": .string(options.duckingLevel),
            "advancedDucking": .bool(options.advancedDucking),
        ]
    ).unwrap()
    let status = try client.send(CommandName.captureStatus).unwrap()
    usleep(useconds_t(options.seconds * 1_000_000))
    let stopped = try client.send(CommandName.captureStop, [:], timeout: 5).unwrap()
    let after = try client.send(CommandName.captureStatus).unwrap()
    return [
        "voiceProcessing": started["voiceProcessing"] ?? .null,
        "heldWhileCapturing": status["heldByThisProcess"] ?? .null,
        "stopReply": stopped,
        "heldAfterStop": after["heldByThisProcess"] ?? .null,
    ]
}

func stopOnSpeakers(_ options: MeasureOptions) throws -> JSONValue {
    let (client, directory) = try runningHelper(options)
    let tone = Signal.tone(frequency: 523, amplitude: 0.2, seconds: 4, sampleRate: StreamFormat.sampleRate)
    let writer = try PlaybackWriter.stream(
        tone, to: directory.appendingPathComponent("playback.sock").path, closeWhenDone: false)
    defer { writer.close() }
    _ = try client.waitForEvent(EventName.playStarted, timeout: 3)
    usleep(1_000_000)
    return try client.send(CommandName.playStop).unwrap()
}

func playLongTone(_ options: MeasureOptions) throws -> JSONValue {
    let (client, directory) = try runningHelper(options)
    let tone = Signal.tone(frequency: 440, amplitude: 0.15, seconds: options.seconds, sampleRate: 24_000)
    let writer = try PlaybackWriter.stream(
        tone, to: directory.appendingPathComponent("playback.sock").path,
        header: PlaybackHeader(sampleRate: 24_000, speech: "attended-tone"))
    defer { writer.close() }
    let started = try client.waitForEvent(EventName.playStarted, timeout: 5)
    let finished = try client.waitForEvent(EventName.playFinished, timeout: options.seconds + 10)
    return ["playedMs": finished.data["playedMs"] ?? .null, "started": started.data]
}

func waitForOtherMicrophoneUser(_ options: MeasureOptions) throws -> JSONValue {
    let (client, _) = try runningHelper(options)
    let before = try client.send(CommandName.micUsers).unwrap()
    let event = try client.waitForEvent(EventName.micUsersChanged, timeout: options.seconds) { event in
        !(event.data["processes"]?.arrayValue ?? []).isEmpty
    }
    return ["before": before, "changed": event.data]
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

    var totalCapturedBytes: Int {
        byteLock.lock()
        defer { byteLock.unlock() }
        return capturedBytes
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

    func bytesArriving(within seconds: Double) -> Int {
        let before = totalCapturedBytes
        usleep(useconds_t(seconds * 1_000_000))
        return totalCapturedBytes - before
    }

    func observerSeesHelper() throws -> Bool {
        let processes = try watcher.send(CommandName.micUsers).unwrap()["processes"]?.arrayValue ?? []
        return processes.contains { $0["pid"]?.intValue == Int(helper.process.processIdentifier) }
    }

    func held() throws -> Bool {
        try client.send(CommandName.captureStatus).unwrap()["heldByThisProcess"]?.boolValue ?? false
    }

    func startCapture(voiceProcessing: Bool) throws -> (ok: Bool, milliseconds: Double, error: String?) {
        let started = uptimeNanoseconds()
        let reply = try client.send(CommandName.captureStart, ["voiceProcessing": .bool(voiceProcessing)], timeout: 10)
        return (reply.failure == nil, Double(uptimeNanoseconds() - started) / 1e6, reply.failure?.message)
    }

    func playTone(seconds: Double, speech: String) throws -> UnixStreamSocket {
        let tone = Signal.tone(frequency: echoToneFrequency, amplitude: 0.05, seconds: seconds, sampleRate: 24_000)
        return try PlaybackWriter.stream(
            tone, to: helper.playbackPath, header: PlaybackHeader(sampleRate: 24_000, speech: speech))
    }

    func play(seconds: Double, speech: String) throws -> UnixStreamSocket {
        let tone = Signal.tone(frequency: 440, amplitude: 0.02, seconds: seconds, sampleRate: 24_000)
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

let voiceUnitStartGapLimitMs = 1_000.0
let noiseFloorBoundDbfs = -90.0
let echoToneFrequency = 1_000.0
let echoRiseBoundDb = 6.0

func levelDbfs(_ samples: [Float]) -> Double {
    PCM.decibelsFullScale(rootMeanSquare: PCM.rootMeanSquare(samples))
}

func toneDb(_ samples: [Float]) -> Double {
    guard !samples.isEmpty else { return -120 }
    let amplitude = Goertzel.amplitude(
        of: echoToneFrequency, in: samples[...], sampleRate: Double(StreamFormat.sampleRate))
    return amplitude > 0 ? max(-120, 20 * log10(amplitude)) : -120
}

func devices(_ options: MeasureOptions) throws -> JSONValue {
    let rig = try DeviceRig(binary: options.binary)
    defer { rig.close() }
    let microphone = try rig.client.send(CommandName.permissionsStatus, ["includeNotifications": false]).unwrap()[
        "microphone"]?.stringValue
    guard microphone == "granted" else {
        throw ClientError(
            "the microphone is \(microphone ?? "unknown") for this process; the devices test never asks for it")
    }
    try rig.client.send(CommandName.playSetVolume, ["volume": 0.5]).unwrap()

    for voiceProcessing in [false, true] {
        let label = voiceProcessing ? "vp" : "plain"
        rig.client.discardEvents()
        let speech = "during-\(label)"
        let writer = try rig.play(seconds: 1.5, speech: speech)
        usleep(300_000)
        let start = try rig.startCapture(voiceProcessing: voiceProcessing)
        let heard = rig.captured(for: 0.5)
        let level = levelDbfs(heard)
        let (played, gap) = rig.playback(speech, timeout: 6)
        writer.close()
        try rig.client.send(CommandName.captureStop).unwrap()
        rig.record(
            "capture starts during playback (\(label))",
            start.ok && level > noiseFloorBoundDbfs && abs((played ?? 0) - 1_500) < 2
                && (gap ?? 9_999) < voiceUnitStartGapLimitMs,
            [
                "startOk": .bool(start.ok), "startMs": .number(start.milliseconds), "error": .optional(start.error),
                "samples": .number(heard.count), "capturedDbfs": .number(level),
                "playedMs": played.map(JSONValue.number) ?? .null, "gapMs": gap.map(JSONValue.number) ?? .null,
            ])
        usleep(200_000)
    }

    for voiceProcessing in [false, true] {
        let label = voiceProcessing ? "vp" : "plain"
        rig.client.discardEvents()
        let start = try rig.startCapture(voiceProcessing: voiceProcessing)
        _ = rig.captured(for: 0.3)
        let baseline = rig.captured(for: 0.8)
        let speech = "over-capture-\(label)"
        let writer = try rig.playTone(seconds: 1.2, speech: speech)
        _ = rig.captured(for: 0.2)
        let during = rig.captured(for: 0.8)
        let played = rig.playedMilliseconds(speech, timeout: 6)
        writer.close()
        let output = rig.maximumOutputLevel()
        try rig.client.send(CommandName.captureStop).unwrap()
        let floor = levelDbfs(baseline)
        let rise = toneDb(during) - toneDb(baseline)
        let echoMustRise = !voiceProcessing
        rig.record(
            "playback starts during capture (\(label))",
            start.ok && floor > noiseFloorBoundDbfs && levelDbfs(during) > noiseFloorBoundDbfs
                && (!echoMustRise || rise > echoRiseBoundDb) && abs((played ?? 0) - 1_200) < 2 && output > 0.001,
            [
                "startOk": .bool(start.ok), "error": .optional(start.error),
                "noiseFloorDbfs": .number(floor), "capturedDuringPlaybackDbfs": .number(levelDbfs(during)),
                "toneBeforeDb": .number(toneDb(baseline)), "toneDuringDb": .number(toneDb(during)),
                "ownVoiceRiseDb": .number(rise),
                "playedMs": played.map(JSONValue.number) ?? .null, "maximumOutputLevel": .number(output),
            ])
        usleep(200_000)
    }

    rig.client.discardEvents()
    let toggleStart = try rig.startCapture(voiceProcessing: false)
    let speech = "toggled"
    let writer = try rig.play(seconds: 8, speech: speech)
    usleep(100_000)
    usleep(300_000)
    var toggles: [JSONValue] = []
    var togglesOk = toggleStart.ok
    for enabled in [true, false, true] {
        let began = uptimeNanoseconds()
        let reply = try rig.client.send(
            CommandName.captureSetVoiceProcessing, ["voiceProcessing": .bool(enabled)], timeout: 10)
        let milliseconds = Double(uptimeNanoseconds() - began) / 1e6
        let level = levelDbfs(rig.captured(for: 0.4))
        togglesOk = togglesOk && reply.failure == nil && level > noiseFloorBoundDbfs
        toggles.append([
            "voiceProcessing": .bool(enabled), "ok": .bool(reply.failure == nil), "switchMs": .number(milliseconds),
            "capturedDbfs": .number(level),
        ])
    }
    let (toggledPlayed, toggledGap) = rig.playback(speech, timeout: 20)
    writer.close()
    try rig.client.send(CommandName.captureStop).unwrap()
    let toggleGapLimit = Double(toggles.count) * voiceUnitStartGapLimitMs
    rig.record(
        "voice processing toggled during capture and playback",
        togglesOk && abs((toggledPlayed ?? 0) - 8_000) < 2 && (toggledGap ?? 9_999) < toggleGapLimit,
        [
            "toggles": .array(toggles), "playedMs": toggledPlayed.map(JSONValue.number) ?? .null,
            "gapMs": toggledGap.map(JSONValue.number) ?? .null,
        ])
    try rig.client.send(CommandName.captureSetVoiceProcessing, ["voiceProcessing": false]).unwrap()

    let muteStart = try rig.startCapture(voiceProcessing: true)
    let muteFloor = levelDbfs(rig.captured(for: 0.4))
    let heldWhile = try rig.held()
    usleep(2_500_000)
    let observedWhile = try rig.observerSeesHelper()
    let stopReply = try rig.client.send(CommandName.captureStop).unwrap()
    usleep(2_500_000)
    let heldAfter = try rig.held()
    let observedAfter = try rig.observerSeesHelper()
    rig.record(
        "stopping releases the device, and the system agrees",
        muteStart.ok && muteFloor > noiseFloorBoundDbfs && heldWhile && observedWhile && !heldAfter && !observedAfter
            && stopReply["released"] == true,
        [
            "noiseFloorDbfs": .number(muteFloor),
            "heldWhileCapturing": .bool(heldWhile), "otherProcessSawItWhileCapturing": .bool(observedWhile),
            "heldAfterStop": .bool(heldAfter), "otherProcessSawItAfterStop": .bool(observedAfter),
        ])

    var cycles: [JSONValue] = []
    var cyclesOk = true
    for cycle in 0..<20 {
        let voiceProcessing = cycle % 2 == 1
        let start = try rig.startCapture(voiceProcessing: voiceProcessing)
        let level = levelDbfs(rig.captured(for: 0.25))
        let stop = try rig.client.send(CommandName.captureStop).unwrap()
        let released = stop["released"]?.boolValue ?? false
        cyclesOk = cyclesOk && start.ok && level > noiseFloorBoundDbfs && released
        cycles.append([
            "vp": .bool(voiceProcessing), "ok": .bool(start.ok && level > noiseFloorBoundDbfs),
            "startMs": .number(start.milliseconds), "capturedDbfs": .number(level), "released": .bool(released),
        ])
    }
    usleep(2_500_000)
    let observedAtEnd = try rig.observerSeesHelper()
    let startTimes = cycles.compactMap { $0["startMs"]?.doubleValue }
    let cycleLevels = cycles.compactMap { $0["capturedDbfs"]?.doubleValue }
    rig.record(
        "20 start and stop cycles", cyclesOk && !observedAtEnd,
        [
            "capturedDbfs": summary(cycleLevels),
            "cycles": .number(cycles.count),
            "failed": .number(cycles.filter { $0["ok"] != true || $0["released"] != true }.count),
            "startMs": summary(startTimes), "otherProcessSawItAtEnd": .bool(observedAtEnd),
        ])
    try checkTheCompactWindow(rig)
    return ["checks": .array(rig.checks), "failures": .number(rig.failures)]
}

func cpuSeconds(of process: Process) -> Double {
    var info = rusage_info_v2()
    let status = withUnsafeMutablePointer(to: &info) { pointer in
        pointer.withMemoryRebound(to: rusage_info_t?.self, capacity: 1) {
            proc_pid_rusage(process.processIdentifier, RUSAGE_INFO_V2, $0)
        }
    }
    guard status == 0 else { return .nan }
    var timebase = mach_timebase_info_data_t()
    mach_timebase_info(&timebase)
    let ticks = Double(info.ri_user_time + info.ri_system_time)
    return ticks * Double(timebase.numer) / Double(timebase.denom) / 1e9
}

func bandsOf(_ events: [ControlEvent], _ key: String) -> [[Double]] {
    events.compactMap { event in
        event.data[key]?.arrayValue?.compactMap(\.doubleValue)
    }.filter { !$0.isEmpty }
}

func bandReport(_ frames: [[Double]]) -> JSONValue {
    guard !frames.isEmpty else { return ["frames": 0] }
    let maximum = (0..<SpectrumBands.count).map { band in frames.map { $0[band] }.max() ?? 0 }
    let lit = frames.map { $0.filter { $0 > 0 }.count }
    return [
        "frames": .number(frames.count),
        "framesWithAnyBandAboveZero": .number(lit.filter { $0 > 0 }.count),
        "bandsAboveZeroPerFrame": summary(lit.map(Double.init)),
        "maximumPerBand": .array(maximum.map { .number(($0 * 100).rounded() / 100) }),
    ]
}

let longestGapCountedAsFlicker = 3

func zerosBetweenSound(_ events: [ControlEvent], _ key: String) -> Int {
    let values = events.compactMap { $0.data[key]?.doubleValue }
    var count = 0
    var run = 0
    var soundBefore = false
    for value in values {
        if value == 0 {
            run += 1
            continue
        }
        if soundBefore, run > 0, run <= longestGapCountedAsFlicker { count += run }
        soundBefore = true
        run = 0
    }
    return count
}

func recordedFrames(_ events: [ControlEvent], level: String, bands: String) -> JSONValue {
    .array(
        events.compactMap { event in
            guard let value = event.data[level], let spectrum = event.data[bands] else { return nil }
            return ["level": value, "bands": spectrum]
        })
}

func rawBandDecibels(_ samples: [Float], sampleRate: Int = StreamFormat.sampleRate) -> JSONValue {
    let step = sampleRate * 33 / 1000
    let analyzer = BandAnalyzer(sampleRate: Double(sampleRate))
    var frames: [[Double]] = []
    var index = 0
    while index + step <= samples.count {
        analyzer.add(Array(samples[index..<(index + step)]))
        frames.append(analyzer.takeDecibels())
        index += step
    }
    guard !frames.isEmpty else { return .null }
    let rounded = { (value: Double) in JSONValue.number((value * 10).rounded() / 10) }
    let percentile = { (share: Double) -> JSONValue in
        .array(
            (0..<SpectrumBands.count).map { band in
                let sorted = frames.map { $0[band] }.sorted()
                return rounded(sorted[min(sorted.count - 1, Int(Double(sorted.count) * share))])
            })
    }
    return [
        "frames": .number(frames.count),
        "maximumDbfsPerBand": .array(
            (0..<SpectrumBands.count).map { band in rounded(frames.map { $0[band] }.max() ?? -120) }),
        "medianDbfsPerBand": percentile(0.5),
        "p90DbfsPerBand": percentile(0.9),
        "p99DbfsPerBand": percentile(0.99),
    ]
}

let defaultSpeechVolume: Float = 0.8

func spectrumOnDevices(_ options: MeasureOptions) throws -> JSONValue {
    let rig = try DeviceRig(binary: options.binary)
    defer { rig.close() }
    let microphone = try rig.client.send(CommandName.permissionsStatus, ["includeNotifications": false]).unwrap()[
        "microphone"]?.stringValue
    guard microphone == "granted" else {
        throw ClientError("the microphone is \(microphone ?? "unknown") for this process; this never asks for it")
    }
    try rig.client.send(CommandName.playSetVolume, ["volume": .number(Double(defaultSpeechVolume))]).unwrap()
    let process = rig.helper.process
    let seconds = options.seconds
    func phase(_ body: () throws -> Void) rethrows -> Double {
        let before = cpuSeconds(of: process)
        let began = uptimeNanoseconds()
        try body()
        let elapsed = Double(uptimeNanoseconds() - began) / 1e9
        return (cpuSeconds(of: process) - before) / elapsed * 100
    }
    usleep(1_000_000)
    let idle = phase { usleep(useconds_t(seconds * 1_000_000)) }

    let start = try rig.startCapture(voiceProcessing: options.voiceProcessing)
    guard start.ok else { throw ClientError("capture did not start: \(start.error ?? "")") }
    _ = rig.captured(for: 1)
    rig.client.discardEvents()
    var quiet: [Float] = []
    let listening = phase { quiet = rig.captured(for: seconds) }
    let listeningEvents = rig.client.events(named: EventName.levels)

    let played = try options.play.map { try WAVAudio.parse(Data(contentsOf: $0)) }
    let playedRate = played?.sampleRate ?? 24_000
    let speech =
        played?.interleavedSamples ?? Signal.speechLike(amplitude: 0.3, seconds: seconds + 1, sampleRate: playedRate)
    let speakingSeconds = played.map { Double($0.frameCount) / Double($0.sampleRate) } ?? seconds
    rig.client.discardEvents()
    var heard: [Float] = []
    let speaking = try phase {
        let writer = try PlaybackWriter.stream(
            speech, to: rig.helper.playbackPath, header: PlaybackHeader(sampleRate: playedRate, speech: "spectrum"))
        defer { writer.close() }
        _ = try rig.client.waitForEvent(EventName.playStarted, timeout: 5)
        heard = rig.captured(for: speakingSeconds)
    }
    let speakingEvents = rig.client.events(named: EventName.levels)
    _ = try? rig.client.send(CommandName.playStop)
    try rig.client.send(CommandName.captureStop).unwrap()
    if let framesOutput = options.framesOutput {
        let frames: JSONValue = [
            "quietRoom": recordedFrames(listeningEvents, level: "input", bands: "inputBands"),
            "assistantSpeaking": recordedFrames(speakingEvents, level: "output", bands: "outputBands"),
        ]
        try frames.lineEncoded.write(to: framesOutput)
    }
    return [
        "voiceProcessing": .bool(options.voiceProcessing),
        "seconds": .number(seconds),
        "cpuPercent": ["idle": .number(idle), "listening": .number(listening), "speaking": .number(speaking)],
        "quietRoom": [
            "capturedDbfs": .number(levelDbfs(quiet)),
            "rawBands": rawBandDecibels(quiet),
            "inputBands": bandReport(bandsOf(listeningEvents, "inputBands")),
            "levelFrames": .number(listeningEvents.count),
        ],
        "speaking": [
            "capturedDbfs": .number(levelDbfs(heard)),
            "rawCapturedBands": rawBandDecibels(heard),
            "outputBands": bandReport(bandsOf(speakingEvents, "outputBands")),
            "inputBands": bandReport(bandsOf(speakingEvents, "inputBands")),
            "levelFrames": .number(speakingEvents.count),
            "levelFramesWithOutputAtZero": .number(speakingEvents.filter { $0.data["output"]?.doubleValue == 0 }.count),
            "outputZerosBetweenSound": .number(zerosBetweenSound(speakingEvents, "output")),
            "rawPlayedBands": rawBandDecibels(speech.map { $0 * defaultSpeechVolume }, sampleRate: playedRate),
        ],
    ]
}

func spectrumOfACaptureFile(_ options: MeasureOptions) throws -> JSONValue {
    guard let file = options.captureFile else { throw ClientError("--capture-file is required") }
    let directory = HelperProcess.temporaryDataDirectory(label: "spectrum-capture")
    let helper = HelperProcess(
        binary: options.binary, dataDirectory: directory, extraArguments: ["--test-mode", "--capture-file", file.path])
    try helper.start()
    defer {
        helper.stop()
        helper.removeDataDirectory()
    }
    let client = try helper.connect()
    let reader = try CaptureReader(path: helper.capturePath)
    defer { reader.close() }
    try client.send(CommandName.captureStart).unwrap()
    _ = try client.waitForEvent(EventName.captureStopped, timeout: 120)
    usleep(100_000)
    let events = client.events(named: EventName.levels)
    if let framesOutput = options.framesOutput {
        try (["personSpeaking": recordedFrames(events, level: "input", bands: "inputBands")] as JSONValue).lineEncoded
            .write(to: framesOutput)
    }
    return [
        "inputBands": bandReport(bandsOf(events, "inputBands")),
        "levelFrames": .number(events.count),
        "inputZerosBetweenSound": .number(zerosBetweenSound(events, "input")),
    ]
}

func writeFacePage(in directory: URL) throws -> URL {
    let url = directory.appendingPathComponent("face.html")
    let html = """
        <!doctype html><html><body style="margin:0;background:transparent;font:13px -apple-system">
        <div data-window-drag style="position:fixed;inset:0;display:grid;place-items:center;color:white">
          <button style="background:none;border:1px solid #fff8;color:white;border-radius:12px">Falar</button>
        </div></body></html>
        """
    try Data(html.utf8).write(to: url)
    return url
}

let faceDragDistance = (x: -120.0, y: 60.0)

func checkTheCompactWindow(_ rig: DeviceRig) throws {
    let page = try writeFacePage(in: rig.helper.dataDirectory)
    try rig.client.send(CommandName.windowShow, ["url": .string(page.absoluteString), "mode": "widget"]).unwrap()
    _ = try? rig.client.waitForEvent(EventName.windowLoaded, timeout: 10)
    usleep(500_000)
    var inspected = try rig.client.send(CommandName.windowInspect).unwrap()
    let deadline = Date().addingTimeInterval(5)
    while (inspected["pageLayout"]?["dragAreas"]?.doubleValue ?? 0) < 1, Date() < deadline {
        usleep(50_000)
        inspected = try rig.client.send(CommandName.windowInspect).unwrap()
    }
    let dragged = try rig.client.send(
        CommandName.windowReplayDrag,
        ["x": 0.5, "y": 0.85, "dx": .number(faceDragDistance.x), "dy": .number(faceDragDistance.y)]
    ).unwrap()
    let movedX = (dragged["after"]?["x"]?.doubleValue ?? 0) - (dragged["before"]?["x"]?.doubleValue ?? 0)
    let movedY = (dragged["after"]?["y"]?.doubleValue ?? 0) - (dragged["before"]?["y"]?.doubleValue ?? 0)
    let pressed = try rig.client.send(CommandName.windowReplayDrag, ["x": 0.5, "y": 0.5]).unwrap()
    let frameAfter = try rig.client.send(CommandName.windowState).unwrap()["frame"]
    rig.record(
        "dragging the face moves the real window, and a press on a control does not",
        movedX == faceDragDistance.x && movedY == faceDragDistance.y
            && dragged["reachedPage"] == false && pressed["after"] == pressed["before"]
            && pressed["reachedPage"] == true
            && frameAfter?["x"]?.doubleValue == dragged["after"]?["x"]?.doubleValue,
        [
            "dragged": dragged, "pressedOnControl": pressed, "frameAfter": frameAfter ?? .null,
        ])
    try rig.client.send(CommandName.windowHide).unwrap()
    let ok =
        inspected["windowUnderCenter"] == true && inspected["windowUnderCorner"] == false
        && inspected["hitCenterIsPage"] == true && inspected["ignoresMouseEvents"] == false
        && inspected["canBecomeKey"] == false && inspected["glass"]?["masked"] == true && inspected["square"] == true
    rig.record("the compact window takes the mouse inside its circle only", ok, ["inspected": inspected])
}

let arguments = Array(CommandLine.arguments.dropFirst())
let subcommand = arguments.first.flatMap { $0.hasPrefix("--") ? nil : $0 } ?? "series"
let options = MeasureOptions.parse(
    subcommand == "series" && arguments.first != "series" ? arguments : Array(arguments.dropFirst()))
do {
    let report: JSONValue
    switch subcommand {
    case "series":
        report = [
            "date": .string(ISO8601DateFormatter().string(from: Date())),
            "os": .string(ProcessInfo.processInfo.operatingSystemVersionString),
            "playStop": try measureStopLatency(options),
            "captureDelay": try measureCaptureDelay(options),
            "microphoneUsers": try measureMicrophoneUsers(options),
            "band": try measureBand(options),
            "timeline": try measureTimeline(options),
        ]
    case "echo": report = try echoReturn(options)
    case "listen": report = try listenFor(options)
    case "stop": report = try stopOnSpeakers(options)
    case "wait-mic-user": report = try waitForOtherMicrophoneUser(options)
    case "loopback": report = try loopback(options)
    case "tone": report = try playLongTone(options)
    case "spectrum": report = try spectrumOnDevices(options)
    case "spectrum-capture": report = try spectrumOfACaptureFile(options)
    case "window":
        let rig = try DeviceRig(binary: options.binary)
        defer { rig.close() }
        try checkTheCompactWindow(rig)
        report = ["checks": .array(rig.checks), "failures": .number(rig.failures)]
    case "devices":
        report = try devices(options)
        if report["failures"]?.intValue != 0 {
            FileHandle.standardError.write(Data("devices test failed\n".utf8))
            FileHandle.standardOutput.write(report.lineEncoded)
            exit(1)
        }
    default:
        FileHandle.standardError.write(Data("unknown subcommand \(subcommand)\n".utf8))
        exit(64)
    }
    let encoded = report.lineEncoded
    if let output = options.output { try encoded.write(to: output) }
    FileHandle.standardOutput.write(encoded)
} catch {
    FileHandle.standardError.write(Data("measure failed: \(error)\n".utf8))
    exit(1)
}
