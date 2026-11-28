import Foundation
import HelperClient
import HelperProtocol

struct MeasureOptions {
    var binary: URL
    var runs = 20
    var captureRuns = 10
    var output: URL?

    static func parse(_ arguments: [String]) -> MeasureOptions {
        var options = MeasureOptions(binary: URL(fileURLWithPath: ".build/release/crowd-control-helper"))
        var remaining = arguments[...]
        while let argument = remaining.popFirst() {
            switch argument {
            case "--binary": options.binary = URL(fileURLWithPath: remaining.popFirst() ?? "")
            case "--runs": options.runs = Int(remaining.popFirst() ?? "") ?? options.runs
            case "--capture-runs": options.captureRuns = Int(remaining.popFirst() ?? "") ?? options.captureRuns
            case "--out": options.output = URL(fileURLWithPath: remaining.popFirst() ?? "")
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

let options = MeasureOptions.parse(Array(CommandLine.arguments.dropFirst()))
do {
    let report: JSONValue = [
        "date": .string(ISO8601DateFormatter().string(from: Date())),
        "host": .string(ProcessInfo.processInfo.hostName.isEmpty ? "unknown" : "this machine"),
        "os": .string(ProcessInfo.processInfo.operatingSystemVersionString),
        "playStop": try measureStopLatency(options),
        "captureDelay": try measureCaptureDelay(options),
        "microphoneUsers": try measureMicrophoneUsers(options),
    ]
    let encoded = report.lineEncoded
    if let output = options.output { try encoded.write(to: output) }
    FileHandle.standardOutput.write(encoded)
} catch {
    FileHandle.standardError.write(Data("measure failed: \(error)\n".utf8))
    exit(1)
}
