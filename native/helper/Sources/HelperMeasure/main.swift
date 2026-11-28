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

func withSinkHelper<Value>(_ options: MeasureOptions, label: String, _ body: (HelperProcess, HelperClient, URL) throws -> Value) throws -> Value {
    let directory = HelperProcess.temporaryDataDirectory(label: label)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let sink = directory.appendingPathComponent("out.wav")
    let helper = HelperProcess(binary: options.binary, dataDirectory: directory, extraArguments: ["--test-mode", "--playback-sink", sink.path])
    try helper.start()
    defer {
        helper.stop()
        helper.removeDataDirectory()
    }
    return try body(helper, try helper.connect(), sink)
}

func playAndWait(_ client: HelperClient, _ helper: HelperProcess, samples: [Float], rate: Int, speech: String) throws -> (started: ControlEvent, finished: ControlEvent) {
    let writer = try PlaybackWriter.stream(samples, to: helper.playbackPath, header: PlaybackHeader(sampleRate: rate, speech: speech))
    defer { writer.close() }
    let started = try client.waitForEvent(EventName.playStarted, timeout: 5) { $0.data["speech"]?.stringValue == speech }
    let finished = try client.waitForEvent(EventName.playFinished, timeout: 10) { $0.data["speech"]?.stringValue == speech }
    return (started, finished)
}

func measureBand(_ options: MeasureOptions) throws -> JSONValue {
    try withSinkHelper(options, label: "band") { helper, client, sink in
        var rows: [JSONValue] = []
        var index = 0
        for (rate, frequencies) in [(16_000, [1_000.0, 4_000, 6_000, 7_000, 7_500]), (24_000, [1_000.0, 4_000, 8_000, 10_000, 11_000, 11_500])] {
            for frequency in frequencies {
                index += 1
                let tone = Signal.tone(frequency: frequency, amplitude: 0.5, seconds: 0.5, sampleRate: rate)
                let (started, _) = try playAndWait(client, helper, samples: tone, rate: rate, speech: "band-\(index)")
                let rendered = try WAVAudio.parse(Data(contentsOf: sink))
                guard let start = started.data["offlineSinkFrame"]?.intValue else { throw ClientError("no sink frame") }
                let window = rendered.interleavedSamples[(start + 4_800)..<(start + 19_200)]
                let amplitude = Goertzel.amplitude(of: frequency, in: window, sampleRate: 48_000)
                rows.append(["streamRate": .number(rate), "frequencyHz": .number(frequency), "gainDb": .number(20 * log10(amplitude / 0.5))])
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
            let (started, finished) = try playAndWait(client, helper, samples: tone, rate: rate, speech: "timeline-\(run)")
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
    let writer = try PlaybackWriter.stream(click, to: directory.appendingPathComponent("playback.sock").path, header: PlaybackHeader(sampleRate: 24_000, speech: "loopback"))
    defer { writer.close() }
    var started: ControlEvent?
    let deadline = Date().addingTimeInterval(5)
    while Date() < deadline, client.events(named: EventName.playFinished).isEmpty {
        reader.read(for: 0.02)
        if started == nil { started = client.events(named: EventName.playStarted).first }
    }
    reader.read(for: 0.3)
    let clocks = client.events(named: EventName.captureClock)
    let baseline = PCM.rootMeanSquare(PCM.floats(fromInt16LittleEndian: reader.data.prefix(StreamFormat.bytes(forMilliseconds: 800))))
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
    guard searchFrom < samples.count, let heard = samples[searchFrom...].firstIndex(where: { abs($0) >= threshold }) else {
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

func playLongTone(_ options: MeasureOptions) throws -> JSONValue {
    let (client, directory) = try runningHelper(options)
    let tone = Signal.tone(frequency: 440, amplitude: 0.15, seconds: options.seconds, sampleRate: 24_000)
    let writer = try PlaybackWriter.stream(tone, to: directory.appendingPathComponent("playback.sock").path, header: PlaybackHeader(sampleRate: 24_000, speech: "attended-tone"))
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
            "band": try measureBand(options),
            "timeline": try measureTimeline(options),
        ]
    case "echo": report = try echoReturn(options)
    case "listen": report = try listenFor(options)
    case "stop": report = try stopOnSpeakers(options)
    case "wait-mic-user": report = try waitForOtherMicrophoneUser(options)
    case "loopback": report = try loopback(options)
    case "tone": report = try playLongTone(options)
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
