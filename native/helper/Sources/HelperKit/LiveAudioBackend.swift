import AVFoundation
import Foundation
import HelperProtocol

private struct Wanted {
    var voice: VoiceProcessingSettings?
    var plainInput: Bool
    var output: Bool
}

private struct Engines {
    let output: RunningEngine?
    let input: RunningEngine?
    let voice: RunningEngine?
}

final class LiveAudioBackend: AudioBackend {
    static let idleDelaySeconds = 2.0
    static let markPollMilliseconds = 5
    static let startRetryDelaysMilliseconds: [UInt32] = [0, 150, 300, 600, 1_000]
    static let settleAfterVoiceStopNanoseconds: UInt64 = 1_200_000_000

    let captureSource = "microphone"
    let speech = SpeechSource()
    var onSpeechMarks: (([SpeechMark]) -> Void)?
    var onEngineInterrupted: (() -> Void)?
    var onEngineStarted: ((AudioEngineReport) -> Void)?
    var onEngineFailed: ((AudioEngineFailure) -> Void)?
    var currentChoice: () -> AudioDeviceChoice = { .none }
    let queue: DispatchQueue
    private let setupQueue = DispatchQueue(label: "crowd-control.helper.audio-setup")
    let meter: LevelMeter
    private var output: RunningEngine?
    private var input: RunningEngine?
    private var voice: RunningEngine?
    private var keptVoiceOnSetupQueue: RunningEngine?
    private var captureSettings: VoiceProcessingSettings?
    private var captureSink: CaptureSink?
    private(set) var captureStartedAtUptimeNanoseconds: UInt64?
    private(set) var captureFirstAudio: CaptureFirstAudio?
    private var volume: Float = 1
    private var idleCheck: DispatchWorkItem?
    private var markTimer: DispatchSourceTimer?
    var lastVoiceStopUptime: UInt64 = 0
    private var reconcilesInFlight = 0

    init(queue: DispatchQueue, meter: LevelMeter) {
        self.queue = queue
        self.meter = meter
    }

    var isCapturing: Bool { captureSettings != nil }

    private var speaking: RunningEngine? { voice ?? output }

    var engineUse: EngineUse {
        EngineUse(
            input: EngineSideUse(
                wanted: captureSettings != nil, running: (voice ?? input)?.engine.isRunning == true),
            output: EngineSideUse(
                wanted: speech.isActive || captureSettings?.enabled == true,
                running: speaking?.engine.isRunning == true),
            settling: reconcilesInFlight > 0)
    }

    func rebuildEngines(completion: @escaping (ControlFailure?) -> Void) {
        let retiring = [voice, input, output].compactMap { $0 }
        voice = nil
        input = nil
        output = nil
        setupQueue.async {
            retiring.forEach { self.stopOnSetupQueue($0) }
            self.keptVoiceOnSetupQueue = nil
        }
        reconcile(completion)
    }

    var inputLatencyNanoseconds: UInt64 {
        guard let capturing = voice ?? input else { return 0 }
        return UInt64(max(0, capturing.engine.inputNode.presentationLatency) * 1e9)
    }

    var outputLatencyNanoseconds: UInt64 {
        let presentation = speaking.map { max(0, $0.engine.outputNode.presentationLatency) } ?? 0
        let ioBuffer = (OutputDevice.bufferMilliseconds() ?? 0) / 1000
        return UInt64((presentation + ioBuffer) * 1e9)
    }

    func startCapture(_ request: CaptureRequest, completion: @escaping (ControlFailure?) -> Void) {
        let requestedAt = uptimeNanoseconds()
        captureSettings = request.settings
        captureSink = request.sink
        reconcile { [weak self] failure in
            guard let self else { return }
            if failure != nil {
                self.captureSettings = nil
                self.captureSink = nil
                self.reconcile { _ in completion(failure) }
                return
            }
            self.captureStartedAtUptimeNanoseconds = uptimeNanoseconds()
            self.captureFirstAudio = (self.voice ?? self.input)?.firstAudio(requestedAt: requestedAt)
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

    static func configure(_ input: AVAudioInputNode, settings: VoiceProcessingSettings) {
        input.voiceProcessingOtherAudioDuckingConfiguration = AVAudioVoiceProcessingOtherAudioDuckingConfiguration(
            enableAdvancedDucking: ObjCBool(settings.advancedDucking),
            duckingLevel: settings.otherAudioDuckingLevel.avLevel
        )
    }

    func stopCapture(completion: @escaping () -> Void) {
        captureSettings = nil
        captureSink = nil
        captureStartedAtUptimeNanoseconds = nil
        captureFirstAudio = nil
        reconcile { _ in completion() }
    }

    func playbackDemanded() throws {
        idleCheck?.cancel()
        if speaking == nil { reconcile { _ in } }
    }

    func shutdown() {
        captureSettings = nil
        captureSink = nil
        stopMarkTimer()
        [voice, input, output].compactMap { $0 }.forEach { engine in setupQueue.sync { self.stopOnSetupQueue(engine) } }
        setupQueue.sync { keptVoiceOnSetupQueue = nil }
        voice = nil
        input = nil
        output = nil
    }

    private func wanted() -> Wanted {
        guard let settings = captureSettings else {
            return Wanted(voice: nil, plainInput: false, output: speech.isActive)
        }
        if settings.enabled { return Wanted(voice: settings, plainInput: false, output: false) }
        return Wanted(voice: nil, plainInput: true, output: speech.isActive)
    }

    private struct ReconcileRun {
        let target: Wanted
        let sink: CaptureSink?
        let choice: AudioDeviceChoice
        let current: Engines
        let volume: Float
        var speaking: RunningEngine?
        var failure: ControlFailure?
        var retired: [RunningEngine] = []
        var keptAfterCapture: RunningEngine?
        var newInput: RunningEngine?
    }

    private func reconcile(_ completion: @escaping (ControlFailure?) -> Void) {
        let start = ReconcileRun(
            target: wanted(), sink: captureSink, choice: currentChoice(),
            current: Engines(output: output, input: input, voice: voice), volume: volume)
        reconcilesInFlight += 1
        setupQueue.async { [weak self] in
            guard let self else { return }
            let built = self.buildSpeaking(start)
            self.queue.async {
                let adopted = self.adopt(built)
                self.setupQueue.async {
                    let started = self.restartInput(adopted)
                    self.queue.async {
                        self.reconcilesInFlight -= 1
                        self.finish(started)
                        completion(started.failure)
                    }
                }
            }
        }
    }

    private func buildSpeaking(_ run: ReconcileRun) -> ReconcileRun {
        var built = run
        do {
            built.speaking = try speakingEngine(for: run)
        } catch {
            built.failure = LiveAudioBackend.failure(error)
        }
        return built
    }

    private func speakingEngine(for run: ReconcileRun) throws -> RunningEngine? {
        if let settings = run.target.voice, let sink = run.sink {
            if let running = run.current.voice { return running }
            let request = VoiceEngineRequest(settings: settings, sink: sink, volume: run.volume, choice: run.choice)
            return try startVoice(request)
        }
        guard run.target.output else { return nil }
        if let running = run.current.output { return running }
        return try startWithRetries { try self.buildOutput(volume: run.volume, choice: run.choice) }
    }

    private func adopt(_ run: ReconcileRun) -> ReconcileRun {
        var adopted = run
        if run.failure == nil {
            adopted.retired = adoptSpeaking(run)
            adopted.keptAfterCapture = keptAfterCapture(run)
        } else if run.target.voice != nil, let old = run.current.voice {
            adopted.retired = [old]
            voice = nil
        }
        return adopted
    }

    private func adoptSpeaking(_ run: ReconcileRun) -> [RunningEngine] {
        let current = run.current
        let speaking = run.speaking
        if let speaking, let generation = speaking.generation, speaking !== current.voice,
            speaking !== current.output
        {
            speech.activate(generation: generation)
        }
        var retired: [RunningEngine] = []
        if let old = current.voice, speaking !== old { retired.append(old) }
        if let old = current.output, speaking !== old { retired.append(old) }
        if let old = current.input, !run.target.plainInput { retired.append(old) }
        voice = speaking?.role == .voice ? speaking : nil
        output = speaking?.role == .output ? speaking : nil
        if !run.target.plainInput { input = nil }
        return retired
    }

    private func restartInput(_ run: ReconcileRun) -> ReconcileRun {
        run.retired.forEach { stopOnSetupQueue($0) }
        if let kept = run.keptAfterCapture { keptVoiceOnSetupQueue = kept }
        guard run.failure == nil else { return run }
        var started = run
        do {
            started.newInput = try startPlainInput(for: run)
        } catch {
            started.failure = LiveAudioBackend.failure(error)
        }
        return started
    }

    private func startPlainInput(for run: ReconcileRun) throws -> RunningEngine? {
        let current = run.current
        guard run.target.plainInput, current.input == nil || run.retired.contains(where: { $0 === current.input }),
            let sink = run.sink
        else { return nil }
        return try startWithRetries { try self.buildInput(sink: sink, choice: run.choice) }
    }

    private func finish(_ run: ReconcileRun) {
        announce(run)
        if let newInput = run.newInput { input = newInput }
        if run.failure != nil, run.target.plainInput, run.newInput == nil {
            let current = run.current
            input = current.input.flatMap { run.retired.contains(where: { $0 === current.input }) ? nil : $0 }
        }
        if output != nil || voice != nil {
            startMarkTimer()
        } else {
            stopMarkTimer()
        }
    }

    private func announce(_ run: ReconcileRun) {
        if let failure = run.failure {
            let role: AudioEngineRole = run.target.voice != nil ? .voice : run.target.plainInput ? .input : .output
            onEngineFailed?(AudioEngineFailure(role: role, message: failure.message))
            return
        }
        let current = run.current
        let started = [run.speaking, run.newInput].compactMap { $0 }.filter { engine in
            engine !== current.voice && engine !== current.output && engine !== current.input
        }
        started.compactMap(\.report).forEach { onEngineStarted?($0) }
    }
}

extension LiveAudioBackend {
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

extension LiveAudioBackend {
    private func startVoice(_ request: VoiceEngineRequest) throws -> RunningEngine {
        let kept = keptVoiceOnSetupQueue
        keptVoiceOnSetupQueue = nil
        if let kept, KeptVoiceEngine.restarts(keptOn: kept.choice, wanted: request.choice),
            let restarted = try? restartKeptVoice(kept, request)
        {
            return restarted
        }
        return try startWithRetries { try self.buildVoice(request) }
    }

    func devicesChanged() {
        let now = currentChoice()
        setupQueue.async {
            guard let kept = self.keptVoiceOnSetupQueue,
                !KeptVoiceEngine.staysKept(keptOn: kept.choice, now: now)
            else { return }
            self.keptVoiceOnSetupQueue = nil
        }
    }

    private func keptAfterCapture(_ run: ReconcileRun) -> RunningEngine? {
        guard run.target.voice == nil, let old = run.current.voice,
            KeptVoiceEngine.keepsAfterCapture(builtOn: old.choice, now: run.choice, stillRunning: old.engine.isRunning)
        else { return nil }
        return old
    }
}
