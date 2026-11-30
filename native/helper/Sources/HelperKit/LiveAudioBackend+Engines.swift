import AVFoundation
import Foundation
import HelperProtocol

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

    init(role: Role, engine: AVAudioEngine, sourceNode: AVAudioSourceNode?, generation: Int?, hasInputTap: Bool) {
        self.role = role
        self.engine = engine
        self.sourceNode = sourceNode
        self.generation = generation
        self.hasInputTap = hasInputTap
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

    func buildInput(sink: CaptureSink) throws -> RunningEngine {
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
        return observeConfiguration(
            of: RunningEngine(role: .input, engine: engine, sourceNode: nil, generation: nil, hasInputTap: true))
    }

    func buildOutput(volume: Float) throws -> RunningEngine {
        let engine = AVAudioEngine()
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

    func buildVoice(settings: VoiceProcessingSettings, sink: CaptureSink, volume: Float) throws -> RunningEngine {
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
        return observeConfiguration(
            of: RunningEngine(
                role: .voice, engine: engine, sourceNode: node, generation: generation, hasInputTap: true))
    }

}
