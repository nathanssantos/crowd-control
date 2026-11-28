import AVFoundation
import Foundation
import HelperProtocol

struct PlaybackStopReport {
    let wasPlaying: Bool
    let silencedAfterMilliseconds: Double
    let method: String
    let details: [String: JSONValue]

    var json: JSONValue {
        var fields = details
        fields["wasPlaying"] = .bool(wasPlaying)
        fields["silencedAfterMs"] = .number(silencedAfterMilliseconds)
        fields["method"] = .string(method)
        return .object(fields)
    }
}

protocol AudioBackend: AnyObject {
    var captureSource: String { get }
    var isCapturing: Bool { get }
    var captureStartedAtUptimeNanoseconds: UInt64? { get }
    var inputLatencyNanoseconds: UInt64 { get }
    var outputLatencyNanoseconds: UInt64 { get }
    var outputLatencyMethod: String { get }
    var speech: SpeechSource { get }
    var onSpeechMarks: (([SpeechMark]) -> Void)? { get set }
    func startCapture(settings: VoiceProcessingSettings, sink: CaptureSink, ended: @escaping () -> Void) throws
    func applyVoiceProcessing(_ settings: VoiceProcessingSettings) throws
    func stopCapture()
    func playbackDemanded() throws
    func stopPlayback(completion: @escaping (PlaybackStopReport) -> Void)
    func setVolume(_ volume: Float)
    func scheduleIdleCheck()
    func shutdown()
}

private func millisecondsSince(_ start: UInt64) -> Double {
    Double(uptimeNanoseconds() - start) / 1e6
}

final class TestAudioBackend: AudioBackend {
    static let renderQuantumFrames: AVAudioFrameCount = 480
    static let maximumCatchUpFrames = 9_600
    static let silencePeak: Float = 1e-4
    static let idleDelaySeconds = 2.0

    let captureSource = "file"
    let speech = SpeechSource()
    var onSpeechMarks: (([SpeechMark]) -> Void)?
    let inputLatencyNanoseconds: UInt64 = 0
    let outputLatencyNanoseconds: UInt64 = 0
    let outputLatencyMethod = "offlineRenderHasNoDevice"
    private let queue: DispatchQueue
    private let captureQueue: DispatchQueue
    private let captureFile: URL?
    private let meter: LevelMeter
    private let engine = AVAudioEngine()
    private let sourceNode: AVAudioSourceNode
    private var sinkWriter: WAVFileWriter?
    private var sinkFrames = 0
    private var renderTimer: DispatchSourceTimer?
    private var renderStartUptime: UInt64 = 0
    private var renderedFrames = 0
    private var silenceProbe: (startedAt: UInt64, completion: (PlaybackStopReport) -> Void)?
    private var captureFeeder: WAVCaptureFeeder?
    private var idleCheck: DispatchWorkItem?

    init(queue: DispatchQueue, captureQueue: DispatchQueue, captureFile: URL?, playbackSink: URL?, meter: LevelMeter) throws {
        self.queue = queue
        self.captureQueue = captureQueue
        self.captureFile = captureFile
        self.meter = meter
        try engine.enableManualRenderingMode(.offline, format: SpeechSource.format, maximumFrameCount: 4096)
        sourceNode = speech.makeNode()
        engine.attach(sourceNode)
        engine.connect(sourceNode, to: engine.mainMixerNode, format: SpeechSource.format)
        if let playbackSink {
            sinkWriter = try WAVFileWriter(url: playbackSink, sampleRate: Int(SpeechSource.sampleRate), channels: 1)
        }
    }

    var isCapturing: Bool { captureFeeder != nil }

    var captureStartedAtUptimeNanoseconds: UInt64? { captureFeeder?.startedAtUptimeNanoseconds }

    func startCapture(settings: VoiceProcessingSettings, sink: CaptureSink, ended: @escaping () -> Void) throws {
        guard let captureFile else {
            throw ControlFailure(code: ErrorCode.captureNoSource, message: "Test mode was started without --capture-file.")
        }
        let audio: WAVAudio
        do {
            audio = try WAVAudio.parse(Data(contentsOf: captureFile))
        } catch {
            throw ControlFailure(code: ErrorCode.captureFailed, message: "The capture file cannot be read: \(error)")
        }
        let chunkFrames = max(1, Int((Double(audio.sampleRate) * 1024 / 48_000).rounded()))
        var created: WAVCaptureFeeder?
        let capture = WAVCaptureFeeder(
            audio: audio,
            chunkFrames: chunkFrames,
            queue: captureQueue,
            deliver: { buffer, heardAt in sink.consume(buffer, firstSampleUptimeNanoseconds: heardAt) },
            ended: { [weak self] in
                self?.queue.async {
                    guard let self, let created, self.captureFeeder === created else { return }
                    self.captureFeeder = nil
                    ended()
                }
            }
        )
        created = capture
        captureFeeder = capture
        capture.start()
    }

    func applyVoiceProcessing(_ settings: VoiceProcessingSettings) throws {}

    func stopCapture() {
        captureFeeder?.stop()
        captureFeeder = nil
    }

    func playbackDemanded() throws {
        idleCheck?.cancel()
        guard renderTimer == nil else { return }
        try engine.start()
        renderStartUptime = uptimeNanoseconds()
        renderedFrames = 0
        speech.useOfflineClock(epochNanoseconds: renderStartUptime, sinkFrames: sinkFrames)
        let timer = DispatchSource.makeTimerSource(flags: .strict, queue: queue)
        timer.schedule(deadline: .now(), repeating: .milliseconds(5), leeway: .microseconds(500))
        timer.setEventHandler { [weak self] in self?.renderDue() }
        timer.resume()
        renderTimer = timer
    }

    func stopPlayback(completion: @escaping (PlaybackStopReport) -> Void) {
        let startedAt = uptimeNanoseconds()
        let wasPlaying = speech.isActive
        _ = speech.stop()
        guard wasPlaying, renderTimer != nil else {
            completion(PlaybackStopReport(wasPlaying: false, silencedAfterMilliseconds: 0, method: "notPlaying", details: [:]))
            return
        }
        silenceProbe = (startedAt, completion)
    }

    func setVolume(_ volume: Float) {
        sourceNode.volume = volume
    }

    func scheduleIdleCheck() {
        idleCheck?.cancel()
        let work = DispatchWorkItem { [weak self] in self?.idleIfPossible() }
        idleCheck = work
        queue.asyncAfter(deadline: .now() + TestAudioBackend.idleDelaySeconds, execute: work)
    }

    func shutdown() {
        stopCapture()
        stopRendering()
        sinkWriter?.close()
    }

    private func idleIfPossible() {
        guard !speech.isActive, silenceProbe == nil else { return }
        stopRendering()
    }

    private func stopRendering() {
        guard let renderTimer else { return }
        renderTimer.cancel()
        self.renderTimer = nil
        engine.stop()
    }

    private func renderDue() {
        let elapsed = Double(uptimeNanoseconds() - renderStartUptime) / 1e9
        var due = Int(elapsed * SpeechSource.sampleRate) - renderedFrames
        if due > TestAudioBackend.maximumCatchUpFrames {
            let skipped = due - TestAudioBackend.maximumCatchUpFrames
            renderedFrames += skipped
            sinkFrames += skipped
            speech.skipOfflineFrames(skipped)
            due = TestAudioBackend.maximumCatchUpFrames
        }
        let quantum = Int(TestAudioBackend.renderQuantumFrames)
        while due >= quantum, renderTimer != nil {
            renderQuantum()
            due -= quantum
        }
        let marks = speech.drainMarks()
        if !marks.isEmpty { onSpeechMarks?(marks) }
    }

    private func renderQuantum() {
        renderedFrames += Int(TestAudioBackend.renderQuantumFrames)
        guard let buffer = AVAudioPCMBuffer(pcmFormat: engine.manualRenderingFormat, frameCapacity: TestAudioBackend.renderQuantumFrames),
              let status = try? engine.renderOffline(TestAudioBackend.renderQuantumFrames, to: buffer),
              status == .success,
              let channel = buffer.floatChannelData
        else { return }
        meter.addOutput(buffer: buffer)
        let samples = Array(UnsafeBufferPointer(start: channel[0], count: Int(buffer.frameLength)))
        try? sinkWriter?.append(interleaved: samples)
        sinkFrames += samples.count
        guard let probe = silenceProbe else { return }
        let peak = samples.reduce(Float(0)) { max($0, abs($1)) }
        guard peak < TestAudioBackend.silencePeak else { return }
        silenceProbe = nil
        probe.completion(PlaybackStopReport(
            wasPlaying: true,
            silencedAfterMilliseconds: millisecondsSince(probe.startedAt),
            method: "observedRenderedSilence",
            details: ["renderQuantumMs": .number(Double(TestAudioBackend.renderQuantumFrames) / SpeechSource.sampleRate * 1000)]
        ))
        scheduleIdleCheck()
    }
}

final class LiveAudioBackend: AudioBackend {
    static let idleDelaySeconds = 2.0
    static let markPollMilliseconds = 5

    let captureSource = "microphone"
    let speech = SpeechSource()
    var onSpeechMarks: (([SpeechMark]) -> Void)?
    let outputLatencyMethod = "presentationLatencyPlusIOBuffer"
    private let queue: DispatchQueue
    private let meter: LevelMeter
    private var engine: AVAudioEngine?
    private var sourceNode: AVAudioSourceNode?
    private var inputTapInstalled = false
    private var captureSettings: VoiceProcessingSettings?
    private var captureSink: CaptureSink?
    private(set) var captureStartedAtUptimeNanoseconds: UInt64?
    private var volume: Float = 1
    private var idleCheck: DispatchWorkItem?
    private var markTimer: DispatchSourceTimer?

    init(queue: DispatchQueue, meter: LevelMeter) {
        self.queue = queue
        self.meter = meter
    }

    var isCapturing: Bool { captureSettings != nil }

    var inputLatencyNanoseconds: UInt64 {
        guard let engine, inputTapInstalled else { return 0 }
        return UInt64(max(0, engine.inputNode.presentationLatency) * 1e9)
    }

    var outputLatencyNanoseconds: UInt64 {
        let presentation = engine.map { max(0, $0.outputNode.presentationLatency) } ?? 0
        let ioBuffer = (OutputDevice.bufferMilliseconds() ?? 0) / 1000
        return UInt64((presentation + ioBuffer) * 1e9)
    }

    func startCapture(settings: VoiceProcessingSettings, sink: CaptureSink, ended: @escaping () -> Void) throws {
        captureSettings = settings
        captureSink = sink
        do {
            try rebuild()
        } catch {
            captureSettings = nil
            captureSink = nil
            try? rebuild()
            throw ControlFailure(code: ErrorCode.captureFailed, message: "The microphone did not start: \(error)")
        }
        captureStartedAtUptimeNanoseconds = uptimeNanoseconds()
    }

    func applyVoiceProcessing(_ settings: VoiceProcessingSettings) throws {
        guard captureSettings != nil else { return }
        captureSettings = settings
        do {
            try rebuild()
        } catch {
            throw ControlFailure(code: ErrorCode.captureFailed, message: "Voice processing did not switch: \(error)")
        }
    }

    func stopCapture() {
        captureSettings = nil
        captureSink = nil
        captureStartedAtUptimeNanoseconds = nil
        try? rebuild()
    }

    func playbackDemanded() throws {
        idleCheck?.cancel()
        if engine == nil { try rebuild() }
    }

    func stopPlayback(completion: @escaping (PlaybackStopReport) -> Void) {
        let startedAt = uptimeNanoseconds()
        let wasPlaying = speech.isActive
        _ = speech.stop()
        guard wasPlaying, let engine else {
            completion(PlaybackStopReport(wasPlaying: false, silencedAfterMilliseconds: 0, method: "notPlaying", details: [:]))
            return
        }
        let stopCall = millisecondsSince(startedAt)
        let presentationLatency = engine.outputNode.presentationLatency * 1000
        let ioBuffer = OutputDevice.bufferMilliseconds() ?? 0
        completion(PlaybackStopReport(
            wasPlaying: true,
            silencedAfterMilliseconds: stopCall + ioBuffer + presentationLatency,
            method: "estimatedFromDeviceLatency",
            details: [
                "stopCallMs": .number(stopCall),
                "presentationLatencyMs": .number(presentationLatency),
                "ioBufferMs": .number(ioBuffer),
            ]
        ))
        scheduleIdleCheck()
    }

    func setVolume(_ volume: Float) {
        self.volume = volume
        sourceNode?.volume = volume
    }

    func scheduleIdleCheck() {
        idleCheck?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self, !self.speech.isActive, self.captureSettings == nil else { return }
            self.tearDown()
        }
        idleCheck = work
        queue.asyncAfter(deadline: .now() + LiveAudioBackend.idleDelaySeconds, execute: work)
    }

    func shutdown() {
        captureSettings = nil
        captureSink = nil
        tearDown()
    }

    private func rebuild() throws {
        tearDown()
        guard captureSettings != nil || speech.isActive else { return }
        let engine = AVAudioEngine()
        if let settings = captureSettings, let sink = captureSink {
            let input = engine.inputNode
            if settings.enabled {
                try input.setVoiceProcessingEnabled(true)
                input.voiceProcessingOtherAudioDuckingConfiguration = AVAudioVoiceProcessingOtherAudioDuckingConfiguration(
                    enableAdvancedDucking: ObjCBool(settings.advancedDucking),
                    duckingLevel: settings.otherAudioDuckingLevel.avLevel
                )
            }
            let format = input.outputFormat(forBus: 0)
            guard format.sampleRate > 0, format.channelCount > 0 else {
                throw ControlFailure(code: ErrorCode.captureFailed, message: "There is no input device.")
            }
            input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, time in
                let heardAt = time.isHostTimeValid ? UInt64(AVAudioTime.seconds(forHostTime: time.hostTime) * 1e9) : uptimeNanoseconds()
                sink.consume(buffer, firstSampleUptimeNanoseconds: heardAt)
            }
            inputTapInstalled = true
        }
        let sourceNode = speech.makeNode()
        engine.attach(sourceNode)
        engine.connect(sourceNode, to: engine.mainMixerNode, format: SpeechSource.format)
        sourceNode.volume = volume
        let meter = self.meter
        engine.mainMixerNode.installTap(onBus: 0, bufferSize: 1024, format: nil) { buffer, _ in meter.addOutput(buffer: buffer) }
        engine.prepare()
        self.engine = engine
        self.sourceNode = sourceNode
        speech.useDeviceClock()
        try engine.start()
        startMarkTimer()
    }

    private func startMarkTimer() {
        let timer = DispatchSource.makeTimerSource(queue: queue)
        timer.schedule(deadline: .now(), repeating: .milliseconds(LiveAudioBackend.markPollMilliseconds), leeway: .milliseconds(1))
        timer.setEventHandler { [weak self] in
            guard let self else { return }
            let marks = self.speech.drainMarks()
            if !marks.isEmpty { self.onSpeechMarks?(marks) }
        }
        timer.resume()
        markTimer = timer
    }

    private func tearDown() {
        markTimer?.cancel()
        markTimer = nil
        guard let engine else { return }
        if inputTapInstalled {
            engine.inputNode.removeTap(onBus: 0)
            inputTapInstalled = false
        }
        engine.mainMixerNode.removeTap(onBus: 0)
        engine.stop()
        let marks = speech.drainMarks()
        if !marks.isEmpty { onSpeechMarks?(marks) }
        self.engine = nil
        sourceNode = nil
    }
}

extension DuckingLevel {
    var avLevel: AVAudioVoiceProcessingOtherAudioDuckingConfiguration.Level {
        switch self {
        case .default: return .default
        case .min: return .min
        case .mid: return .mid
        case .max: return .max
        }
    }
}
