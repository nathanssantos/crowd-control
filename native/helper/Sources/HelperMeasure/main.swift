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

    static func parse(_ arguments: [String]) -> MeasureOptions {
        var options = MeasureOptions(binary: URL(fileURLWithPath: ".build/release/crowd-control-helper"))
        var remaining = arguments[...]
        while let argument = remaining.popFirst() {
            switch argument {
            case "--binary": options.binary = URL(fileURLWithPath: remaining.popFirst() ?? "")
            case "--runs": options.runs = Int(remaining.popFirst() ?? "") ?? options.runs
            case "--capture-runs": options.captureRuns = Int(remaining.popFirst() ?? "") ?? options.captureRuns
            case "--out": options.output = URL(fileURLWithPath: remaining.popFirst() ?? "")
            case "--data-dir": options.dataDirectory = URL(fileURLWithPath: remaining.popFirst() ?? "", isDirectory: true)
            case "--voice-processing": options.voiceProcessing = remaining.popFirst() == "on"
            case "--ducking-level": options.duckingLevel = remaining.popFirst() ?? options.duckingLevel
            case "--advanced-ducking": options.advancedDucking = remaining.popFirst() != "off"
            case "--seconds": options.seconds = Double(remaining.popFirst() ?? "") ?? options.seconds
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
        guard reply["method"]?.stringValue == "observedRenderedSilence", let value = reply["silencedAfterMs"]?.doubleValue else {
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
    let samples = Signal.silence(seconds: onsetSeconds, sampleRate: sampleRate, channels: 2)
        + Signal.tone(frequency: 1000, amplitude: 0.5, seconds: 0.3, sampleRate: sampleRate, channels: 2)
    let wav = directory.appendingPathComponent("onset.wav")
    try WAVAudio(sampleRate: sampleRate, channels: 2, interleavedSamples: samples).encodedInt16().write(to: wav)
    let helper = HelperProcess(binary: options.binary, dataDirectory: directory, extraArguments: ["--test-mode", "--capture-file", wav.path])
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
        guard let index = ToneDetectorIndex.firstLoud(in: reader.data), let arrival = reader.arrivalUptime(ofByte: index * 2) else {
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
    guard let playbackStartBytes = startBytes, let playbackEndBytes = endBytes, playbackEndBytes > playbackStartBytes else {
        throw ClientError("playback did not start and finish while capturing")
    }
    reader.read(for: 0.3)
    let baseline = PCM.rootMeanSquare(PCM.floats(fromInt16LittleEndian: reader.data.subdata(in: StreamFormat.bytes(forMilliseconds: 300)..<max(StreamFormat.bytes(forMilliseconds: 300), baselineBytes))))
    let during = PCM.rootMeanSquare(PCM.floats(fromInt16LittleEndian: reader.data.subdata(in: playbackStartBytes..<playbackEndBytes)))
    let playedLevel = PCM.rootMeanSquare(played)
    return [
        "voiceProcessing": .bool(options.voiceProcessing),
        "playedDbfs": .number(PCM.decibelsFullScale(rootMeanSquare: playedLevel)),
        "capturedBaselineDbfs": .number(PCM.decibelsFullScale(rootMeanSquare: baseline)),
        "capturedDuringPlaybackDbfs": .number(PCM.decibelsFullScale(rootMeanSquare: during)),
        "echoReturnDb": .number(PCM.decibelsFullScale(rootMeanSquare: during) - PCM.decibelsFullScale(rootMeanSquare: playedLevel)),
        "aboveBaselineDb": .number(PCM.decibelsFullScale(rootMeanSquare: during) - PCM.decibelsFullScale(rootMeanSquare: baseline)),
    ]
}

func listenFor(_ options: MeasureOptions) throws -> JSONValue {
    let (client, _) = try runningHelper(options)
    let started = try client.send(CommandName.captureStart, [
        "voiceProcessing": .bool(options.voiceProcessing),
        "otherAudioDuckingLevel": .string(options.duckingLevel),
        "advancedDucking": .bool(options.advancedDucking),
    ]).unwrap()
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
    let writer = try PlaybackWriter.stream(tone, to: directory.appendingPathComponent("playback.sock").path, closeWhenDone: false)
    defer { writer.close() }
    _ = try client.waitForEvent(EventName.playStarted, timeout: 3)
    usleep(1_000_000)
    return try client.send(CommandName.playStop).unwrap()
}

func waitForOtherMicrophoneUser(_ options: MeasureOptions) throws -> JSONValue {
    let (client, _) = try runningHelper(options)
    let before = try client.send(CommandName.micUsers).unwrap()
    let event = try client.waitForEvent(EventName.micUsersChanged, timeout: options.seconds) { event in
        !(event.data["processes"]?.arrayValue ?? []).isEmpty
    }
    return ["before": before, "changed": event.data]
}

let arguments = Array(CommandLine.arguments.dropFirst())
let subcommand = arguments.first.flatMap { $0.hasPrefix("--") ? nil : $0 } ?? "series"
let options = MeasureOptions.parse(subcommand == "series" && arguments.first != "series" ? arguments : Array(arguments.dropFirst()))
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
        ]
    case "echo": report = try echoReturn(options)
    case "listen": report = try listenFor(options)
    case "stop": report = try stopOnSpeakers(options)
    case "wait-mic-user": report = try waitForOtherMicrophoneUser(options)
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
