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
    let inputLatencyNanoseconds: UInt64 = 0
    let outputLatencyNanoseconds: UInt64 = 0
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

    func startCapture(_ request: CaptureRequest, completion: @escaping (ControlFailure?) -> Void) {
        do {
            try startFileCapture(sink: request.sink, ended: request.ended)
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
