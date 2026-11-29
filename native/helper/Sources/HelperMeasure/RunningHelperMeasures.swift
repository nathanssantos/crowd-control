import Foundation
import HelperClient
import HelperProtocol

func loopback(_ options: MeasureOptions) throws -> JSONValue {
    let (client, directory) = try runningHelper(options)
    let reader = try CaptureReader(path: directory.appendingPathComponent("capture.sock").path)
    defer { reader.close() }
    try client.send(CommandName.captureStart, ["voiceProcessing": .bool(options.voiceProcessing)]).unwrap()
    defer { _ = try? client.send(CommandName.captureStop) }
    reader.read(for: 1.0)
    var click = Signal.silence(seconds: loopbackClickOffsetSeconds, sampleRate: 24_000)
    click += SineTone(frequency: 2_000, amplitude: 0.5).samples(seconds: 0.01, sampleRate: 24_000)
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
    return try clickDelay(ClickRecording(client: client, reader: reader, started: started), options: options)
}

let loopbackClickOffsetSeconds = 0.3

struct ClickRecording {
    let client: HelperClient
    let reader: CaptureReader
    let started: ControlEvent?
}

func clickDelay(_ recording: ClickRecording, options: MeasureOptions) throws -> JSONValue {
    let clocks = recording.client.events(named: EventName.captureClock)
    let baseline = PCM.rootMeanSquare(
        PCM.floats(fromInt16LittleEndian: recording.reader.data.prefix(StreamFormat.bytes(forMilliseconds: 800))))
    let samples = PCM.floats(fromInt16LittleEndian: recording.reader.data)
    let threshold = Float(max(0.05, baseline * 8))
    guard let started = recording.started,
        let outputStart = started.data["outputStartUptimeNs"]?.doubleValue,
        let outputLatency = started.data["outputLatencyNs"]?.doubleValue,
        let clock = clocks.last,
        let clockFrame = clock.data["frame"]?.doubleValue,
        let clockUptime = clock.data["uptimeNs"]?.doubleValue,
        let inputLatency = clock.data["inputLatencyNs"]?.doubleValue
    else { throw ClientError("the playback or the capture clock did not arrive") }
    let expectedClickNs = outputStart + loopbackClickOffsetSeconds * 1e9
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
        SineTone(frequency: 440, amplitude: 0.3).samples(seconds: 0.5, sampleRate: StreamFormat.sampleRate)
            + SineTone(frequency: 880, amplitude: 0.3).samples(seconds: 0.5, sampleRate: StreamFormat.sampleRate)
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
    let tone = SineTone(frequency: 523, amplitude: 0.2).samples(seconds: 4, sampleRate: StreamFormat.sampleRate)
    let writer = try PlaybackWriter.stream(
        tone, to: directory.appendingPathComponent("playback.sock").path, closeWhenDone: false)
    defer { writer.close() }
    _ = try client.waitForEvent(EventName.playStarted, timeout: 3)
    usleep(1_000_000)
    return try client.send(CommandName.playStop).unwrap()
}

func playLongTone(_ options: MeasureOptions) throws -> JSONValue {
    let (client, directory) = try runningHelper(options)
    let tone = SineTone(frequency: 440, amplitude: 0.15).samples(seconds: options.seconds, sampleRate: 24_000)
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
