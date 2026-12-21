import AVFoundation
import Foundation
import HelperProtocol

final class TestAudioBackend: AudioBackend {
    static let renderQuantumFrames: AVAudioFrameCount = 480
    static let maximumCatchUpFrames = 9_600
    static let silencePeak: Float = 1e-4
    static let idleDelaySeconds = 2.0

    let captureSource = "file"
    let speech = SpeechSource()
    var onSpeechMarks: (([SpeechMark]) -> Void)?
    var onEngineInterrupted: (() -> Void)?
    var onEngineStarted: ((AudioEngineReport) -> Void)?
    var onEngineFailed: ((AudioEngineFailure) -> Void)?
    var currentChoice: () -> AudioDeviceChoice = { .none }
    let inputLatencyNanoseconds: UInt64 = 0
    let outputLatencyNanoseconds: UInt64 = 0
    private let queue: DispatchQueue
    private let captureQueue: DispatchQueue
    private let startQueue = DispatchQueue(label: "crowd-control.helper.test-capture-start")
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
    private var captureRequest: CaptureRequest?
    private var idleCheck: DispatchWorkItem?
    private var inputHalted = false
    private var outputHalted = false
    private var input = SimulatedInput(format: nil, start: .immediate)
    private var pendingStart: Int?
    private var startCount = 0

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

    var isCapturing: Bool { captureFeeder != nil || pendingStart != nil }

    private var isRendering: Bool { renderTimer != nil }

    private(set) var captureStartedAtUptimeNanoseconds: UInt64?
    private(set) var captureFirstAudio: CaptureFirstAudio?

    func startCapture(_ request: CaptureRequest, completion: @escaping (ControlFailure?) -> Void) {
        let requestedAt = uptimeNanoseconds()
        let route = currentChoice().route
        let wait = FirstSoundWait(route: route, opensOutput: request.settings.enabled)
        let inputFormat = input.format.map {
            AudioStreamFormat(sampleRate: Double($0.sampleRate), channels: $0.channels)
        }
        let opening = SimulatedInputOpening(start: input.start) { [weak self] in
            self?.queue.async { self?.onEngineInterrupted?() }
        }
        startCount += 1
        let token = startCount
        pendingStart = token
        startQueue.async { [weak self] in
            let heard = Result {
                try wait.run(inputFormat: { inputFormat }, signals: opening.signals, restartEngine: opening.restart)
            }
            self?.queue.async {
                guard let self else { return }
                guard self.pendingStart == token else {
                    return completion(
                        ControlFailure(
                            code: ErrorCode.captureFailed,
                            message: "The capture stopped before the microphone delivered audio."))
                }
                self.pendingStart = nil
                do {
                    let report = try heard.get()
                    try self.startFileCapture(request, fromSeconds: 0)
                    self.captureStartedAtUptimeNanoseconds = self.captureFeeder?.startedAtUptimeNanoseconds
                    self.captureFirstAudio = CaptureFirstAudio(
                        afterNanoseconds: uptimeNanoseconds() - requestedAt, attempts: 1,
                        engineRestarts: report.engineRestarts, input: route.input, inputFormat: inputFormat)
                    completion(nil)
                } catch let failure as ControlFailure {
                    completion(failure)
                } catch {
                    completion(ControlFailure(code: ErrorCode.captureFailed, message: "\(error)"))
                }
            }
        }
    }

    private func startFileCapture(_ request: CaptureRequest, fromSeconds offset: Double) throws {
        guard let captureFile else {
            throw ControlFailure(
                code: ErrorCode.captureNoSource, message: "Test mode was started without --capture-file.")
        }
        let parsed: WAVAudio
        do {
            parsed = try WAVAudio.parse(Data(contentsOf: captureFile))
        } catch {
            throw ControlFailure(code: ErrorCode.captureFailed, message: "The capture file cannot be read: \(error)")
        }
        let audio = input.format.map { parsed.heard(through: $0) } ?? parsed
        let chunkFrames = max(1, Int((Double(audio.sampleRate) * 1024 / 48_000).rounded()))
        var created: WAVCaptureFeeder?
        let sink = request.sink
        let ended = request.ended
        let capture = WAVCaptureFeeder(
            audio: audio,
            chunkFrames: chunkFrames,
            queue: captureQueue,
            deliver: { buffer, heardAt in sink.consume(buffer, firstSampleUptimeNanoseconds: heardAt) },
            ended: { [weak self] in
                self?.queue.async {
                    guard let self, let created, self.captureFeeder === created else { return }
                    self.captureFeeder = nil
                    self.captureRequest = nil
                    self.captureStartedAtUptimeNanoseconds = nil
                    self.captureFirstAudio = nil
                    ended()
                }
            }
        )
        created = capture
        captureFeeder = capture
        captureRequest = request
        inputHalted = false
        capture.start(fromSeconds: offset)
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
        captureRequest = nil
        pendingStart = nil
        captureStartedAtUptimeNanoseconds = nil
        captureFirstAudio = nil
        inputHalted = false
    }

    func playbackDemanded() throws {
        idleCheck?.cancel()
        guard renderTimer == nil, !outputHalted else { return }
        try startRendering()
    }

    private func startRendering() throws {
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
        outputHalted = false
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

struct SimulatedRouteChange {
    let previous: AudioDeviceChoice
    let next: AudioDeviceChoice
    let present: AudioDeviceCatalog

    var inputEngineStops: Bool {
        guard let pinned = previous.pinned.input else { return previous.route.input?.id != next.route.input?.id }
        return !present.inputs.contains { $0.id == pinned.id }
    }

    var outputEngineStops: Bool {
        guard let pinned = previous.pinned.output else { return previous.route.output?.id != next.route.output?.id }
        return !present.outputs.contains { $0.id == pinned.id }
    }
}

struct SimulatedInputFormat: Equatable {
    let sampleRate: Int
    let channels: Int
}

extension TestAudioBackend {
    var engineUse: EngineUse {
        EngineUse(
            input: EngineSideUse(wanted: isCapturing, running: captureFeeder != nil && !inputHalted),
            output: EngineSideUse(wanted: isRendering || outputHalted, running: isRendering),
            settling: pendingStart != nil)
    }

    func simulateRouteChange(_ change: SimulatedRouteChange, input simulated: SimulatedInput) {
        let inputStops = change.inputEngineStops || simulated.format != input.format
        input = simulated
        var interrupted = false
        if inputStops, let feeder = captureFeeder, !inputHalted {
            feeder.stop()
            inputHalted = true
            interrupted = true
        }
        if change.outputEngineStops, isRendering {
            stopRendering()
            outputHalted = true
            interrupted = true
        }
        if interrupted { onEngineInterrupted?() }
    }

    func devicesChanged() {}

    func rebuildEngines(completion: @escaping (ControlFailure?) -> Void) {
        do {
            if let feeder = captureFeeder, let request = captureRequest {
                let position = feeder.deliveredSeconds
                feeder.stop()
                try startFileCapture(request, fromSeconds: position)
            }
            if outputHalted || isRendering {
                stopRendering()
                outputHalted = false
                try startRendering()
            }
            completion(nil)
        } catch let failure as ControlFailure {
            completion(failure)
        } catch {
            completion(ControlFailure(code: ErrorCode.captureFailed, message: "\(error)"))
        }
    }
}

extension WAVAudio {
    func heard(through format: SimulatedInputFormat) -> WAVAudio {
        let mono = (0..<frameCount).map { frame in
            (0..<channels).reduce(Float(0)) { $0 + interleavedSamples[frame * channels + $1] } / Float(channels)
        }
        let resampled = WAVAudio.resample(mono, from: sampleRate, to: format.sampleRate)
        return WAVAudio(
            sampleRate: format.sampleRate, channels: format.channels,
            interleavedSamples: resampled.flatMap { Array(repeating: $0, count: format.channels) })
    }

    private static func resample(_ samples: [Float], from inputRate: Int, to outputRate: Int) -> [Float] {
        guard inputRate != outputRate, !samples.isEmpty,
            let input = AVAudioFormat(standardFormatWithSampleRate: Double(inputRate), channels: 1),
            let output = AVAudioFormat(standardFormatWithSampleRate: Double(outputRate), channels: 1),
            let converter = AVAudioConverter(from: input, to: output),
            let source = AVAudioPCMBuffer(pcmFormat: input, frameCapacity: AVAudioFrameCount(samples.count))
        else { return samples }
        source.frameLength = AVAudioFrameCount(samples.count)
        samples.withUnsafeBufferPointer { source.floatChannelData![0].update(from: $0.baseAddress!, count: $0.count) }
        let capacity = AVAudioFrameCount(Double(samples.count) * Double(outputRate) / Double(inputRate)) + 1024
        guard let destination = AVAudioPCMBuffer(pcmFormat: output, frameCapacity: capacity) else { return samples }
        var supplied = false
        var error: NSError?
        converter.convert(to: destination, error: &error) { _, status in
            guard !supplied else {
                status.pointee = .endOfStream
                return nil
            }
            supplied = true
            status.pointee = .haveData
            return source
        }
        guard error == nil, let channel = destination.floatChannelData else { return samples }
        return Array(UnsafeBufferPointer(start: channel[0], count: Int(destination.frameLength)))
    }
}
