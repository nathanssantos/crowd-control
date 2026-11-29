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
    func startCapture(
        settings: VoiceProcessingSettings, sink: CaptureSink, ended: @escaping () -> Void,
        completion: @escaping (ControlFailure?) -> Void)
    func applyVoiceProcessing(_ settings: VoiceProcessingSettings, completion: @escaping (ControlFailure?) -> Void)
    func stopCapture(completion: @escaping () -> Void)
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
    var captureFile: URL?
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

    init(queue: DispatchQueue, captureQueue: DispatchQueue, captureFile: URL?, playbackSink: URL?, meter: LevelMeter)
        throws
    {
        self.queue = queue
        self.captureQueue = captureQueue
        self.captureFile = captureFile
        self.meter = meter
        try engine.enableManualRenderingMode(.offline, format: SpeechSource.format, maximumFrameCount: 4096)
        let made = speech.makeNode()
        sourceNode = made.node
        speech.activate(generation: made.generation)
        engine.attach(sourceNode)
        engine.connect(sourceNode, to: engine.mainMixerNode, format: SpeechSource.format)
        if let playbackSink {
            sinkWriter = try WAVFileWriter(url: playbackSink, sampleRate: Int(SpeechSource.sampleRate), channels: 1)
        }
    }

    var isCapturing: Bool { captureFeeder != nil }

    var captureStartedAtUptimeNanoseconds: UInt64? { captureFeeder?.startedAtUptimeNanoseconds }

    func startCapture(
        settings: VoiceProcessingSettings, sink: CaptureSink, ended: @escaping () -> Void,
        completion: @escaping (ControlFailure?) -> Void
    ) {
        do {
            try startFileCapture(sink: sink, ended: ended)
            completion(nil)
        } catch let failure as ControlFailure {
            completion(failure)
        } catch {
            completion(ControlFailure(code: ErrorCode.captureFailed, message: "\(error)"))
        }
    }

    private func startFileCapture(sink: CaptureSink, ended: @escaping () -> Void) throws {
        guard let captureFile else {
            throw ControlFailure(
                code: ErrorCode.captureNoSource, message: "Test mode was started without --capture-file.")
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

    func applyVoiceProcessing(_ settings: VoiceProcessingSettings, completion: @escaping (ControlFailure?) -> Void) {
        completion(nil)
    }

    func stopCapture(completion: @escaping () -> Void) {
        stopFileCapture()
        completion()
    }

    private func stopFileCapture() {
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
            completion(
                PlaybackStopReport(wasPlaying: false, silencedAfterMilliseconds: 0, method: "notPlaying", details: [:]))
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
        stopFileCapture()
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
        guard
            let buffer = AVAudioPCMBuffer(
                pcmFormat: engine.manualRenderingFormat, frameCapacity: TestAudioBackend.renderQuantumFrames),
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
        probe.completion(
            PlaybackStopReport(
                wasPlaying: true,
                silencedAfterMilliseconds: millisecondsSince(probe.startedAt),
                method: "observedRenderedSilence",
                details: [
                    "renderQuantumMs": .number(
                        Double(TestAudioBackend.renderQuantumFrames) / SpeechSource.sampleRate * 1000)
                ]
            ))
        scheduleIdleCheck()
    }
}

private final class RunningEngine {
    enum Role {
        case output
        case input
        case voice
    }

    let role: Role
    let engine: AVAudioEngine
    let sourceNode: AVAudioSourceNode?
    let generation: Int?
    let hasInputTap: Bool

    init(role: Role, engine: AVAudioEngine, sourceNode: AVAudioSourceNode?, generation: Int?, hasInputTap: Bool) {
        self.role = role
        self.engine = engine
        self.sourceNode = sourceNode
        self.generation = generation
        self.hasInputTap = hasInputTap
    }

    func stop() {
        if hasInputTap { engine.inputNode.removeTap(onBus: 0) }
        if sourceNode != nil { engine.mainMixerNode.removeTap(onBus: 0) }
        engine.stop()
    }
}

final class LiveAudioBackend: AudioBackend {
    static let idleDelaySeconds = 2.0
    static let markPollMilliseconds = 5
    static let startRetryDelaysMilliseconds: [UInt32] = [0, 150, 300, 600, 1_000]
    static let settleAfterVoiceStopNanoseconds: UInt64 = 1_200_000_000
    static let firstBufferWaitNanoseconds: UInt64 = 800_000_000

    let captureSource = "microphone"
    let speech = SpeechSource()
    var onSpeechMarks: (([SpeechMark]) -> Void)?
    let outputLatencyMethod = "presentationLatencyPlusIOBuffer"
    private let queue: DispatchQueue
    private let setupQueue = DispatchQueue(label: "crowd-control.helper.audio-setup")
    private let meter: LevelMeter
    private var output: RunningEngine?
    private var input: RunningEngine?
    private var voice: RunningEngine?
    private var captureSettings: VoiceProcessingSettings?
    private var captureSink: CaptureSink?
    private(set) var captureStartedAtUptimeNanoseconds: UInt64?
    private var volume: Float = 1
    private var idleCheck: DispatchWorkItem?
    private var markTimer: DispatchSourceTimer?
    private var lastVoiceStopUptime: UInt64 = 0

    init(queue: DispatchQueue, meter: LevelMeter) {
        self.queue = queue
        self.meter = meter
    }

    var isCapturing: Bool { captureSettings != nil }

    private var speaking: RunningEngine? { voice ?? output }

    var inputLatencyNanoseconds: UInt64 {
        guard let capturing = voice ?? input else { return 0 }
        return UInt64(max(0, capturing.engine.inputNode.presentationLatency) * 1e9)
    }

    var outputLatencyNanoseconds: UInt64 {
        let presentation = speaking.map { max(0, $0.engine.outputNode.presentationLatency) } ?? 0
        let ioBuffer = (OutputDevice.bufferMilliseconds() ?? 0) / 1000
        return UInt64((presentation + ioBuffer) * 1e9)
    }

    func startCapture(
        settings: VoiceProcessingSettings, sink: CaptureSink, ended: @escaping () -> Void,
        completion: @escaping (ControlFailure?) -> Void
    ) {
        captureSettings = settings
        captureSink = sink
        reconcile { [weak self] failure in
            guard let self else { return }
            if failure != nil {
                self.captureSettings = nil
                self.captureSink = nil
                self.reconcile { _ in completion(failure) }
                return
            }
            self.captureStartedAtUptimeNanoseconds = uptimeNanoseconds()
            completion(nil)
        }
    }

    func applyVoiceProcessing(_ settings: VoiceProcessingSettings, completion: @escaping (ControlFailure?) -> Void) {
        guard let previous = captureSettings else { return completion(nil) }
        captureSettings = settings
        guard previous.enabled == settings.enabled, let running = voice else { return reconcile(completion) }
        setupQueue.async {
            LiveAudioBackend.configure(running.engine.inputNode, settings: settings)
            self.queue.async { completion(nil) }
        }
    }

    private static func configure(_ input: AVAudioInputNode, settings: VoiceProcessingSettings) {
        input.voiceProcessingOtherAudioDuckingConfiguration = AVAudioVoiceProcessingOtherAudioDuckingConfiguration(
            enableAdvancedDucking: ObjCBool(settings.advancedDucking),
            duckingLevel: settings.otherAudioDuckingLevel.avLevel
        )
    }

    func stopCapture(completion: @escaping () -> Void) {
        captureSettings = nil
        captureSink = nil
        captureStartedAtUptimeNanoseconds = nil
        reconcile { _ in completion() }
    }

    func playbackDemanded() throws {
        idleCheck?.cancel()
        if speaking == nil { reconcile { _ in } }
    }

    func stopPlayback(completion: @escaping (PlaybackStopReport) -> Void) {
        let startedAt = uptimeNanoseconds()
        let wasPlaying = speech.isActive
        _ = speech.stop()
        guard wasPlaying, let speaking else {
            completion(
                PlaybackStopReport(wasPlaying: false, silencedAfterMilliseconds: 0, method: "notPlaying", details: [:]))
            return
        }
        let stopCall = millisecondsSince(startedAt)
        let presentationLatency = speaking.engine.outputNode.presentationLatency * 1000
        let ioBuffer = OutputDevice.bufferMilliseconds() ?? 0
        completion(
            PlaybackStopReport(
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
        output?.sourceNode?.volume = volume
        voice?.sourceNode?.volume = volume
    }

    func scheduleIdleCheck() {
        idleCheck?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self, !self.speech.isActive, self.captureSettings == nil else { return }
            self.reconcile { _ in }
        }
        idleCheck = work
        queue.asyncAfter(deadline: .now() + LiveAudioBackend.idleDelaySeconds, execute: work)
    }

    func shutdown() {
        captureSettings = nil
        captureSink = nil
        stopMarkTimer()
        [voice, input, output].compactMap { $0 }.forEach { engine in setupQueue.sync { self.stopOnSetupQueue(engine) } }
        voice = nil
        input = nil
        output = nil
    }

    private struct Wanted {
        var voice: VoiceProcessingSettings?
        var plainInput: Bool
        var output: Bool
    }

    private func wanted() -> Wanted {
        guard let settings = captureSettings else {
            return Wanted(voice: nil, plainInput: false, output: speech.isActive)
        }
        if settings.enabled { return Wanted(voice: settings, plainInput: false, output: false) }
        return Wanted(voice: nil, plainInput: true, output: speech.isActive)
    }

    private func reconcile(_ completion: @escaping (ControlFailure?) -> Void) {
        let target = wanted()
        let sink = captureSink
        let current = (output: output, input: input, voice: voice)
        let volume = self.volume
        setupQueue.async { [weak self] in
            guard let self else { return }
            var failure: ControlFailure?
            var speaking: RunningEngine?
            do {
                if let settings = target.voice, let sink {
                    speaking =
                        try current.voice
                        ?? self.startWithRetries { try self.buildVoice(settings: settings, sink: sink, volume: volume) }
                } else if target.output {
                    speaking = try current.output ?? self.startWithRetries { try self.buildOutput(volume: volume) }
                }
            } catch {
                failure = LiveAudioBackend.failure(error)
            }
            self.queue.async {
                var retired: [RunningEngine] = []
                if failure == nil {
                    if let speaking, let generation = speaking.generation, speaking !== current.voice,
                        speaking !== current.output
                    {
                        self.speech.activate(generation: generation)
                    }
                    if let old = current.voice, speaking !== old { retired.append(old) }
                    if let old = current.output, speaking !== old { retired.append(old) }
                    if let old = current.input, !target.plainInput { retired.append(old) }
                    self.voice = speaking?.role == .voice ? speaking : nil
                    self.output = speaking?.role == .output ? speaking : nil
                    if !target.plainInput { self.input = nil }
                } else if target.voice != nil, let old = current.voice {
                    retired.append(old)
                    self.voice = nil
                }
                self.setupQueue.async {
                    retired.forEach { self.stopOnSetupQueue($0) }
                    var newInput: RunningEngine?
                    if failure == nil, target.plainInput,
                        current.input == nil || retired.contains(where: { $0 === current.input }), let sink
                    {
                        do {
                            newInput = try self.startWithRetries { try self.buildInput(sink: sink) }
                        } catch {
                            failure = LiveAudioBackend.failure(error)
                        }
                    }
                    self.queue.async {
                        if let newInput { self.input = newInput }
                        if failure != nil, target.plainInput, newInput == nil {
                            self.input = current.input.flatMap {
                                retired.contains(where: { $0 === current.input }) ? nil : $0
                            }
                        }
                        if self.output != nil || self.voice != nil {
                            self.startMarkTimer()
                        } else {
                            self.stopMarkTimer()
                        }
                        completion(failure)
                    }
                }
            }
        }
    }

    private static func failure(_ error: Error) -> ControlFailure {
        error as? ControlFailure
            ?? ControlFailure(code: ErrorCode.captureFailed, message: "The audio engine did not start: \(error)")
    }

    private func stopOnSetupQueue(_ engine: RunningEngine) {
        engine.stop()
        if engine.role == .voice { lastVoiceStopUptime = uptimeNanoseconds() }
    }

    private func settleAfterVoiceStop() {
        let elapsed = uptimeNanoseconds() - lastVoiceStopUptime
        guard lastVoiceStopUptime > 0, elapsed < LiveAudioBackend.settleAfterVoiceStopNanoseconds else { return }
        usleep(useconds_t((LiveAudioBackend.settleAfterVoiceStopNanoseconds - elapsed) / 1_000))
    }

    private func startWithRetries(_ build: () throws -> RunningEngine) throws -> RunningEngine {
        var lastError: Error?
        for delay in LiveAudioBackend.startRetryDelaysMilliseconds {
            if delay > 0 { usleep(delay * 1_000) }
            settleAfterVoiceStop()
            do {
                return try build()
            } catch {
                lastError = error
            }
        }
        if let failure = lastError as? ControlFailure { throw failure }
        throw ControlFailure(
            code: ErrorCode.captureFailed,
            message: "The audio engine did not start: \(lastError.map { "\($0)" } ?? "unknown")")
    }

    private func attachSpeech(to engine: AVAudioEngine, volume: Float) -> (AVAudioSourceNode, Int) {
        let made = speech.makeNode()
        engine.attach(made.node)
        engine.connect(made.node, to: engine.mainMixerNode, format: SpeechSource.format)
        made.node.volume = volume
        let meter = self.meter
        engine.mainMixerNode.installTap(onBus: 0, bufferSize: 1024, format: nil) { buffer, _ in
            meter.addOutput(buffer: buffer)
        }
        return (made.node, made.generation)
    }

    private final class FirstBuffer {
        private let lock = NSLock()
        private var arrived = false
        private var buffers = 0

        func received(sound: Bool) {
            lock.lock()
            buffers += 1
            if sound { arrived = true }
            lock.unlock()
        }

        var hasArrived: Bool {
            lock.lock()
            defer { lock.unlock() }
            return arrived
        }

        var anyBuffer: Bool {
            lock.lock()
            defer { lock.unlock() }
            return buffers > 0
        }
    }

    private func tap(_ engine: AVAudioEngine, sink: CaptureSink, firstBuffer: FirstBuffer) throws {
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else {
            throw ControlFailure(code: ErrorCode.captureFailed, message: "There is no input device.")
        }
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, time in
            firstBuffer.received(sound: LiveAudioBackend.carriesSound(buffer))
            let heardAt =
                time.isHostTimeValid
                ? UInt64(AVAudioTime.seconds(forHostTime: time.hostTime) * 1e9) : uptimeNanoseconds()
            sink.consume(buffer, firstSampleUptimeNanoseconds: heardAt)
        }
    }

    static func carriesSound(_ buffer: AVAudioPCMBuffer) -> Bool {
        guard let channels = buffer.floatChannelData, buffer.frameLength > 0 else { return false }
        return UnsafeBufferPointer(start: channels[0], count: Int(buffer.frameLength)).contains { $0 != 0 }
    }

    private func awaitSound(_ firstBuffer: FirstBuffer) throws {
        let deadline = uptimeNanoseconds() + LiveAudioBackend.firstBufferWaitNanoseconds
        while !firstBuffer.hasArrived, uptimeNanoseconds() < deadline { usleep(10_000) }
        guard firstBuffer.hasArrived else {
            throw ControlFailure(
                code: ErrorCode.captureFailed,
                message: firstBuffer.anyBuffer
                    ? "The microphone started but delivered only silence."
                    : "The microphone started but delivered no audio."
            )
        }
    }

    private func buildInput(sink: CaptureSink) throws -> RunningEngine {
        let engine = AVAudioEngine()
        let firstBuffer = FirstBuffer()
        try tap(engine, sink: sink, firstBuffer: firstBuffer)
        engine.prepare()
        do {
            try engine.start()
            try awaitSound(firstBuffer)
        } catch {
            engine.inputNode.removeTap(onBus: 0)
            engine.stop()
            throw error
        }
        return RunningEngine(role: .input, engine: engine, sourceNode: nil, generation: nil, hasInputTap: true)
    }

    private func buildOutput(volume: Float) throws -> RunningEngine {
        let engine = AVAudioEngine()
        let (node, generation) = attachSpeech(to: engine, volume: volume)
        engine.prepare()
        do {
            try engine.start()
        } catch {
            engine.mainMixerNode.removeTap(onBus: 0)
            throw error
        }
        return RunningEngine(
            role: .output, engine: engine, sourceNode: node, generation: generation, hasInputTap: false)
    }

    private func buildVoice(settings: VoiceProcessingSettings, sink: CaptureSink, volume: Float) throws -> RunningEngine
    {
        let engine = AVAudioEngine()
        let (node, generation) = attachSpeech(to: engine, volume: volume)
        let input = engine.inputNode
        do {
            try input.setVoiceProcessingEnabled(true)
            LiveAudioBackend.configure(input, settings: settings)
            let firstBuffer = FirstBuffer()
            try tap(engine, sink: sink, firstBuffer: firstBuffer)
            engine.prepare()
            try engine.start()
            try awaitSound(firstBuffer)
        } catch {
            engine.mainMixerNode.removeTap(onBus: 0)
            input.removeTap(onBus: 0)
            engine.stop()
            lastVoiceStopUptime = uptimeNanoseconds()
            throw error
        }
        return RunningEngine(role: .voice, engine: engine, sourceNode: node, generation: generation, hasInputTap: true)
    }

    private func startMarkTimer() {
        guard markTimer == nil else { return }
        let timer = DispatchSource.makeTimerSource(queue: queue)
        timer.schedule(
            deadline: .now(), repeating: .milliseconds(LiveAudioBackend.markPollMilliseconds), leeway: .milliseconds(1))
        timer.setEventHandler { [weak self] in
            guard let self else { return }
            let marks = self.speech.drainMarks()
            if !marks.isEmpty { self.onSpeechMarks?(marks) }
        }
        timer.resume()
        markTimer = timer
    }

    private func stopMarkTimer() {
        markTimer?.cancel()
        markTimer = nil
        let marks = speech.drainMarks()
        if !marks.isEmpty { onSpeechMarks?(marks) }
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
