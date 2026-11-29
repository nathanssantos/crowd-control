import Foundation
import HelperClient
import HelperProtocol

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

struct CPUMeter {
    let process: Process

    func percent(during body: () throws -> Void) rethrows -> Double {
        let before = cpuSeconds(of: process)
        let began = uptimeNanoseconds()
        try body()
        let elapsed = Double(uptimeNanoseconds() - began) / 1e9
        return (cpuSeconds(of: process) - before) / elapsed * 100
    }
}

struct SpectrumRecording {
    let idleCPUPercent: Double
    let listeningCPUPercent: Double
    let speakingCPUPercent: Double
    let quiet: [Float]
    let listeningEvents: [ControlEvent]
    let heard: [Float]
    let speakingEvents: [ControlEvent]
    let speech: [Float]
    let playedRate: Int

    var frames: JSONValue {
        [
            "quietRoom": recordedFrames(listeningEvents, level: "input", bands: "inputBands"),
            "assistantSpeaking": recordedFrames(speakingEvents, level: "output", bands: "outputBands"),
        ]
    }

    func report(_ options: MeasureOptions) -> JSONValue {
        [
            "voiceProcessing": .bool(options.voiceProcessing),
            "seconds": .number(options.seconds),
            "cpuPercent": [
                "idle": .number(idleCPUPercent), "listening": .number(listeningCPUPercent),
                "speaking": .number(speakingCPUPercent),
            ],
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
                "levelFramesWithOutputAtZero": .number(
                    speakingEvents.filter { $0.data["output"]?.doubleValue == 0 }.count),
                "outputZerosBetweenSound": .number(zerosBetweenSound(speakingEvents, "output")),
                "rawPlayedBands": rawBandDecibels(speech.map { $0 * defaultSpeechVolume }, sampleRate: playedRate),
            ],
        ]
    }
}

func spectrumOnDevices(_ options: MeasureOptions) throws -> JSONValue {
    let rig = try DeviceRig(binary: options.binary)
    defer { rig.close() }
    try requireMicrophoneGranted(rig, asker: "this")
    try rig.client.send(CommandName.playSetVolume, ["volume": .number(Double(defaultSpeechVolume))]).unwrap()
    let meter = CPUMeter(process: rig.helper.process)
    let seconds = options.seconds
    usleep(1_000_000)
    let idle = meter.percent { usleep(useconds_t(seconds * 1_000_000)) }

    let start = try rig.startCapture(voiceProcessing: options.voiceProcessing)
    guard start.ok else { throw ClientError("capture did not start: \(start.error ?? "")") }
    _ = rig.captured(for: 1)
    rig.client.discardEvents()
    var quiet: [Float] = []
    let listening = meter.percent { quiet = rig.captured(for: seconds) }
    let listeningEvents = rig.client.events(named: EventName.levels)

    let played = try options.play.map { try WAVAudio.parse(Data(contentsOf: $0)) }
    let playedRate = played?.sampleRate ?? 24_000
    let speech =
        played?.interleavedSamples ?? Signal.speechLike(amplitude: 0.3, seconds: seconds + 1, sampleRate: playedRate)
    let speakingSeconds = played.map { Double($0.frameCount) / Double($0.sampleRate) } ?? seconds
    rig.client.discardEvents()
    var heard: [Float] = []
    let speaking = try meter.percent {
        let writer = try PlaybackWriter.stream(
            speech, to: rig.helper.playbackPath, header: PlaybackHeader(sampleRate: playedRate, speech: "spectrum"))
        defer { writer.close() }
        _ = try rig.client.waitForEvent(EventName.playStarted, timeout: 5)
        heard = rig.captured(for: speakingSeconds)
    }
    let speakingEvents = rig.client.events(named: EventName.levels)
    _ = try? rig.client.send(CommandName.playStop)
    try rig.client.send(CommandName.captureStop).unwrap()
    let recording = SpectrumRecording(
        idleCPUPercent: idle, listeningCPUPercent: listening, speakingCPUPercent: speaking, quiet: quiet,
        listeningEvents: listeningEvents, heard: heard, speakingEvents: speakingEvents, speech: speech,
        playedRate: playedRate)
    if let framesOutput = options.framesOutput { try recording.frames.lineEncoded.write(to: framesOutput) }
    return recording.report(options)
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
