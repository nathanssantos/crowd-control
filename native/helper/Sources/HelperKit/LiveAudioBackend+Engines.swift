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
    var configurationObserver: NSObjectProtocol?
    var route = AudioRoute(input: nil, output: nil)
    var startAttempts = 1
    var firstSound: FirstSoundReport?

    init(role: Role, engine: AVAudioEngine, sourceNode: AVAudioSourceNode?, generation: Int?, hasInputTap: Bool) {
        self.role = role
        self.engine = engine
        self.sourceNode = sourceNode
        self.generation = generation
        self.hasInputTap = hasInputTap
    }

    func firstAudio(requestedAt: UInt64) -> CaptureFirstAudio {
        CaptureFirstAudio(
            afterNanoseconds: uptimeNanoseconds() - requestedAt, attempts: startAttempts,
            engineRestarts: firstSound?.engineRestarts ?? 0, input: route.input)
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
        } catch {
            running.stop()
            throw error
        }
        return running
    }

    func buildOutput(volume: Float, pinned: AudioDevice?) throws -> RunningEngine {
        let engine = AVAudioEngine()
        try LiveAudioBackend.pin(engine.outputNode, to: pinned)
        let (node, generation) = attachSpeech(to: engine, volume: volume)
        engine.prepare()
        do {
            try engine.start()
        } catch {
            engine.mainMixerNode.removeTap(onBus: 0)
            throw error
        }
        return observeConfiguration(
            of: RunningEngine(
                role: .output, engine: engine, sourceNode: node, generation: generation, hasInputTap: false))
    }

    func buildVoice(_ request: VoiceEngineRequest) throws -> RunningEngine {
        let engine = AVAudioEngine()
        let (node, generation) = attachSpeech(to: engine, volume: request.volume)
        let running = RunningEngine(
            role: .voice, engine: engine, sourceNode: node, generation: generation, hasInputTap: true)
        running.route = request.choice.route
        let input = InputTap(sink: request.sink)
        do {
            try engine.inputNode.setVoiceProcessingEnabled(true)
            try LiveAudioBackend.pin(engine.inputNode, to: request.choice.pinned.input)
            try LiveAudioBackend.pin(engine.outputNode, to: request.choice.pinned.output)
            LiveAudioBackend.configure(engine.inputNode, settings: request.settings)
            try tap(engine, input: input)
            engine.prepare()
            _ = observeConfiguration(of: running)
            try engine.start()
            running.firstSound = try awaitSound(running, input: input)
        } catch {
            running.stop()
            lastVoiceStopUptime = uptimeNanoseconds()
            throw error
        }
        return running
    }
}
