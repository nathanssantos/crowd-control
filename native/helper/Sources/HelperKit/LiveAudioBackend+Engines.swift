import AVFoundation
import Foundation
import HelperProtocol

struct VoiceEngineRequest {
    let settings: VoiceProcessingSettings
    let sink: CaptureSink
    let volume: Float
    let choice: AudioDeviceChoice
}

final class RunningEngine {
    let role: AudioEngineRole
    let engine: AVAudioEngine
    let sourceNode: AVAudioSourceNode?
    let generation: Int?
    let hasInputTap: Bool
    var configurationObserver: NSObjectProtocol?
    var route = AudioRoute(input: nil, output: nil)
    var choice = AudioDeviceChoice.none
    var origin = CaptureEngineOrigin.built
    var startAttempts = 1
    var firstSound: FirstSoundReport?

    var report: AudioEngineReport?

    init(
        role: AudioEngineRole, engine: AVAudioEngine, sourceNode: AVAudioSourceNode?, generation: Int?,
        hasInputTap: Bool
    ) {
        self.role = role
        self.engine = engine
        self.sourceNode = sourceNode
        self.generation = generation
        self.hasInputTap = hasInputTap
    }

    func firstAudio(requestedAt: UInt64) -> CaptureFirstAudio {
        CaptureFirstAudio(
            afterNanoseconds: uptimeNanoseconds() - requestedAt, attempts: startAttempts,
            engineRestarts: firstSound?.engineRestarts ?? 0, input: route.input, inputFormat: report?.input?.format,
            engine: origin)
    }

    var inputFormat: AudioStreamFormat? {
        role == .output ? nil : LiveAudioBackend.streamFormat(engine.inputNode.inputFormat(forBus: 0))
    }

    func describe() -> AudioEngineReport {
        AudioEngineReport(
            role: role,
            input: role == .output ? nil : AudioEndpoint(device: route.input, format: inputFormat),
            output: role == .input
                ? nil
                : AudioEndpoint(
                    device: route.output,
                    format: LiveAudioBackend.streamFormat(engine.outputNode.outputFormat(forBus: 0))))
    }

    func stop() {
        if let configurationObserver { NotificationCenter.default.removeObserver(configurationObserver) }
        configurationObserver = nil
        if hasInputTap { engine.inputNode.removeTap(onBus: 0) }
        if sourceNode != nil { engine.mainMixerNode.removeTap(onBus: 0) }
        engine.stop()
    }
}

extension LiveAudioBackend {
    static func streamFormat(_ format: AVAudioFormat) -> AudioStreamFormat? {
        let described = AudioStreamFormat(sampleRate: format.sampleRate, channels: Int(format.channelCount))
        return described.isUsable ? described : nil
    }

    static func failure(_ error: Error) -> ControlFailure {
        error as? ControlFailure
            ?? ControlFailure(code: ErrorCode.captureFailed, message: "The audio engine did not start: \(error)")
    }

    static func pin(_ node: AVAudioIONode, to device: AudioDevice?) throws {
        guard let device else { return }
        guard let object = CoreAudioRouteWatcher.audioObject(forDeviceID: device.id) else {
            throw ControlFailure(
                code: ErrorCode.captureFailed, message: "The chosen device (\(device.name)) is not connected.")
        }
        do {
            try node.auAudioUnit.setDeviceID(object)
        } catch {
            throw ControlFailure(
                code: ErrorCode.captureFailed,
                message: "The audio engine did not take the chosen device (\(device.name)): \(error)")
        }
    }

    func observeConfiguration(of running: RunningEngine) -> RunningEngine {
        running.configurationObserver = NotificationCenter.default.addObserver(
            forName: .AVAudioEngineConfigurationChange, object: running.engine, queue: nil
        ) { [weak self] _ in
            guard let self else { return }
            self.queue.async { self.onEngineInterrupted?() }
        }
        return running
    }

    func stopOnSetupQueue(_ engine: RunningEngine) {
        engine.stop()
        if engine.role == .voice { lastVoiceStopUptime = uptimeNanoseconds() }
    }

    private func settleAfterVoiceStop() {
        let elapsed = uptimeNanoseconds() - lastVoiceStopUptime
        guard lastVoiceStopUptime > 0, elapsed < LiveAudioBackend.settleAfterVoiceStopNanoseconds else { return }
        usleep(useconds_t((LiveAudioBackend.settleAfterVoiceStopNanoseconds - elapsed) / 1_000))
    }

    func startWithRetries(_ build: () throws -> RunningEngine) throws -> RunningEngine {
        let firstAttemptAt = uptimeNanoseconds()
        var lastError: Error?
        for (index, delay) in LiveAudioBackend.startRetryDelaysMilliseconds.enumerated() {
            let withinBudget = EngineStartAttempts.mayBegin(
                firstAttemptAtNanoseconds: firstAttemptAt, nowNanoseconds: uptimeNanoseconds())
            guard index == 0 || withinBudget else { break }
            if delay > 0 { usleep(delay * 1_000) }
            settleAfterVoiceStop()
            do {
                let running = try build()
                running.startAttempts = index + 1
                return running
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
        installOutputMeter(on: engine)
        return (made.node, made.generation)
    }

    private func installOutputMeter(on engine: AVAudioEngine) {
        let meter = self.meter
        engine.mainMixerNode.installTap(onBus: 0, bufferSize: 1024, format: nil) { buffer, _ in
            meter.addOutput(buffer: buffer)
        }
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

    private struct InputTap {
        let sink: CaptureSink
        let firstBuffer = FirstBuffer()
    }

    private func tap(_ engine: AVAudioEngine, input tapped: InputTap) throws {
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else {
            throw ControlFailure(code: ErrorCode.captureFailed, message: "There is no input device.")
        }
        let sink = tapped.sink
        let firstBuffer = tapped.firstBuffer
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

    private func awaitSound(_ running: RunningEngine, input: InputTap) throws -> FirstSoundReport {
        let engine = running.engine
        return try FirstSoundWait(route: running.route, opensOutput: running.role == .voice).run(
            inputFormat: { running.inputFormat },
            signals: {
                FirstSoundSignals(
                    soundArrived: input.firstBuffer.hasArrived, anyBuffer: input.firstBuffer.anyBuffer,
                    engineStopped: !engine.isRunning)
            },
            restartEngine: {
                engine.inputNode.removeTap(onBus: 0)
                engine.stop()
                try self.tap(engine, input: input)
                engine.prepare()
                try engine.start()
            })
    }

    func buildInput(sink: CaptureSink, choice: AudioDeviceChoice) throws -> RunningEngine {
        let engine = AVAudioEngine()
        let running = RunningEngine(role: .input, engine: engine, sourceNode: nil, generation: nil, hasInputTap: true)
        running.route = choice.route
        let input = InputTap(sink: sink)
        do {
            try LiveAudioBackend.pin(engine.inputNode, to: choice.pinned.input)
            try tap(engine, input: input)
            engine.prepare()
            _ = observeConfiguration(of: running)
            try engine.start()
            running.firstSound = try awaitSound(running, input: input)
            running.report = running.describe()
        } catch {
            running.stop()
            throw error
        }
        return running
    }

    func buildOutput(volume: Float, choice: AudioDeviceChoice) throws -> RunningEngine {
        let engine = AVAudioEngine()
        try LiveAudioBackend.pin(engine.outputNode, to: choice.pinned.output)
        let (node, generation) = attachSpeech(to: engine, volume: volume)
        engine.prepare()
        do {
            try engine.start()
        } catch {
            engine.mainMixerNode.removeTap(onBus: 0)
            throw error
        }
        let running = RunningEngine(
            role: .output, engine: engine, sourceNode: node, generation: generation, hasInputTap: false)
        running.route = choice.route
        running.report = running.describe()
        return observeConfiguration(of: running)
    }

    func buildVoice(_ request: VoiceEngineRequest) throws -> RunningEngine {
        let engine = AVAudioEngine()
        let (node, generation) = attachSpeech(to: engine, volume: request.volume)
        let running = RunningEngine(
            role: .voice, engine: engine, sourceNode: node, generation: generation, hasInputTap: true)
        do {
            try engine.inputNode.setVoiceProcessingEnabled(true)
            try LiveAudioBackend.pin(engine.inputNode, to: request.choice.pinned.input)
            try LiveAudioBackend.pin(engine.outputNode, to: request.choice.pinned.output)
            try start(voice: running, request)
        } catch {
            running.stop()
            lastVoiceStopUptime = uptimeNanoseconds()
            throw error
        }
        return running
    }

    func restartKeptVoice(_ kept: RunningEngine, _ request: VoiceEngineRequest) throws -> RunningEngine {
        let running = RunningEngine(
            role: .voice, engine: kept.engine, sourceNode: kept.sourceNode, generation: kept.generation,
            hasInputTap: true)
        running.origin = .kept
        running.sourceNode?.volume = request.volume
        do {
            installOutputMeter(on: running.engine)
            try start(voice: running, request)
        } catch {
            running.stop()
            throw error
        }
        return running
    }

    private func start(voice running: RunningEngine, _ request: VoiceEngineRequest) throws {
        let engine = running.engine
        running.route = request.choice.route
        running.choice = request.choice
        let input = InputTap(sink: request.sink)
        LiveAudioBackend.configure(engine.inputNode, settings: request.settings)
        try tap(engine, input: input)
        engine.prepare()
        _ = observeConfiguration(of: running)
        try engine.start()
        running.firstSound = try awaitSound(running, input: input)
        running.report = running.describe()
    }
}
