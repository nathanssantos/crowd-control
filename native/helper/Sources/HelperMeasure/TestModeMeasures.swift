import Foundation
import HelperClient
import HelperProtocol

func measureStopLatency(_ options: MeasureOptions) throws -> JSONValue {
    let directory = HelperProcess.temporaryDataDirectory(label: "stop")
    let helper = HelperProcess(binary: options.binary, dataDirectory: directory, extraArguments: ["--test-mode"])
    try helper.start()
    defer {
        helper.stop()
        helper.removeDataDirectory()
    }
    let client = try helper.connect()
    let tone = SineTone(frequency: 440, amplitude: 0.5).samples(seconds: 3, sampleRate: StreamFormat.sampleRate)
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
        + SineTone(frequency: 1000, amplitude: 0.5).samples(seconds: 0.3, sampleRate: sampleRate, channels: 2)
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

struct PlayedClip {
    let samples: [Float]
    let rate: Int
    let speech: String
}

func playAndWait(_ client: HelperClient, _ helper: HelperProcess, _ clip: PlayedClip) throws
    -> (started: ControlEvent, finished: ControlEvent)
{
    let speech = clip.speech
    let writer = try PlaybackWriter.stream(
        clip.samples, to: helper.playbackPath, header: PlaybackHeader(sampleRate: clip.rate, speech: speech))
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
                let tone = SineTone(frequency: frequency, amplitude: 0.5).samples(seconds: 0.5, sampleRate: rate)
                let (started, _) = try playAndWait(
                    client, helper, PlayedClip(samples: tone, rate: rate, speech: "band-\(index)"))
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
            let tone = SineTone(frequency: 440, amplitude: 0.5).samples(seconds: 0.4, sampleRate: rate)
            let (started, finished) = try playAndWait(
                client, helper, PlayedClip(samples: tone, rate: rate, speech: "timeline-\(run)"))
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
