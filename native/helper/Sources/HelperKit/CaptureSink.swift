import AVFoundation
import Foundation
import HelperProtocol

final class LevelMeter {
    private let lock = NSLock()
    private var input = LevelAccumulator()
    private var output = LevelAccumulator()

    func addInput(_ samples: UnsafeBufferPointer<Int16>) {
        lock.lock()
        input.add(samples)
        lock.unlock()
    }

    func addOutput(_ samples: UnsafeBufferPointer<Float>) {
        lock.lock()
        output.add(samples)
        lock.unlock()
    }

    func take() -> (input: Double, output: Double) {
        lock.lock()
        defer { lock.unlock() }
        return (input.take(), output.take())
    }

    func addOutput(buffer: AVAudioPCMBuffer) {
        guard let channels = buffer.floatChannelData else { return }
        let count = Int(buffer.frameLength)
        for channel in 0..<Int(buffer.format.channelCount) {
            addOutput(UnsafeBufferPointer(start: channels[channel], count: count))
        }
    }
}

final class CaptureSink {
    static let streamFormat = AVAudioFormat(
        commonFormat: .pcmFormatInt16,
        sampleRate: Double(StreamFormat.sampleRate),
        channels: AVAudioChannelCount(StreamFormat.channels),
        interleaved: true
    )!

    static let clockIntervalFrames = StreamFormat.sampleRate

    private let deliver: (Data) -> Void
    private let clock: (Int, UInt64) -> Void
    private let meter: LevelMeter
    private var converter: AVAudioConverter?
    private var converterInputFormat: AVAudioFormat?
    private var deliveredFrames = 0
    private var nextClockFrame = 0

    init(meter: LevelMeter, deliver: @escaping (Data) -> Void, clock: @escaping (Int, UInt64) -> Void) {
        self.meter = meter
        self.deliver = deliver
        self.clock = clock
    }

    static let channelsDownmixedByTheConverter: AVAudioChannelCount = 2

    static func firstChannel(of buffer: AVAudioPCMBuffer) -> AVAudioPCMBuffer? {
        guard buffer.format.channelCount > channelsDownmixedByTheConverter,
              let source = buffer.floatChannelData,
              let mono = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: buffer.format.sampleRate, channels: 1, interleaved: false),
              let copy = AVAudioPCMBuffer(pcmFormat: mono, frameCapacity: buffer.frameLength),
              let destination = copy.floatChannelData
        else { return nil }
        copy.frameLength = buffer.frameLength
        destination[0].update(from: source[0], count: Int(buffer.frameLength))
        return copy
    }

    func consume(_ incoming: AVAudioPCMBuffer, firstSampleUptimeNanoseconds: UInt64) {
        guard incoming.frameLength > 0, incoming.format.sampleRate > 0 else { return }
        let buffer = CaptureSink.firstChannel(of: incoming) ?? incoming
        if converterInputFormat != buffer.format {
            converter = AVAudioConverter(from: buffer.format, to: CaptureSink.streamFormat)
            converter?.downmix = true
            converterInputFormat = buffer.format
        }
        guard let converter else { return }
        let ratio = CaptureSink.streamFormat.sampleRate / buffer.format.sampleRate
        let capacity = AVAudioFrameCount((Double(buffer.frameLength) * ratio).rounded(.up)) + 64
        guard let output = AVAudioPCMBuffer(pcmFormat: CaptureSink.streamFormat, frameCapacity: capacity) else { return }
        var supplied = false
        var error: NSError?
        _ = converter.convert(to: output, error: &error) { _, status in
            if supplied {
                status.pointee = .noDataNow
                return nil
            }
            supplied = true
            status.pointee = .haveData
            return buffer
        }
        guard error == nil, output.frameLength > 0, let channel = output.int16ChannelData else { return }
        let samples = UnsafeBufferPointer(start: channel[0], count: Int(output.frameLength))
        meter.addInput(samples)
        if deliveredFrames >= nextClockFrame {
            clock(deliveredFrames, firstSampleUptimeNanoseconds)
            nextClockFrame = deliveredFrames + CaptureSink.clockIntervalFrames
        }
        deliveredFrames += samples.count
        deliver(Data(buffer: samples))
    }
}

final class WAVCaptureFeeder {
    private(set) var startedAtUptimeNanoseconds: UInt64 = 0
    private let audio: WAVAudio
    private let chunkFrames: Int
    private let format: AVAudioFormat
    private let timer: DispatchSourceTimer
    private var deliveredFrames = 0
    private var finished = false
    private var started = false

    init(audio: WAVAudio, chunkFrames: Int, queue: DispatchQueue, deliver: @escaping (AVAudioPCMBuffer, UInt64) -> Void, ended: @escaping () -> Void) {
        self.audio = audio
        self.chunkFrames = chunkFrames
        format = AVAudioFormat(
            commonFormat: .pcmFormatFloat32,
            sampleRate: Double(audio.sampleRate),
            channels: AVAudioChannelCount(audio.channels),
            interleaved: false
        )!
        timer = DispatchSource.makeTimerSource(flags: .strict, queue: queue)
        let tickNanoseconds = max(1_000_000, Int(Double(chunkFrames) / Double(audio.sampleRate) * 1e9 / 4))
        timer.schedule(deadline: .now(), repeating: .nanoseconds(tickNanoseconds), leeway: .microseconds(200))
        timer.setEventHandler { [weak self] in
            guard let self, !self.finished else { return }
            let elapsed = Double(uptimeNanoseconds() - self.startedAtUptimeNanoseconds) / 1e9
            let framesHeard = min(self.audio.frameCount, Int(elapsed * Double(self.audio.sampleRate)))
            while self.deliveredFrames + self.chunkFrames <= framesHeard
                || (framesHeard == self.audio.frameCount && self.deliveredFrames < framesHeard)
            {
                let count = min(self.chunkFrames, framesHeard - self.deliveredFrames)
                let heardAt = self.startedAtUptimeNanoseconds + UInt64(Double(self.deliveredFrames) / Double(self.audio.sampleRate) * 1e9)
                deliver(self.makeBuffer(from: self.deliveredFrames, count: count), heardAt)
                self.deliveredFrames += count
            }
            if self.deliveredFrames >= self.audio.frameCount {
                self.finished = true
                self.timer.cancel()
                ended()
            }
        }
    }

    func start() {
        guard !started else { return }
        started = true
        startedAtUptimeNanoseconds = uptimeNanoseconds()
        timer.resume()
    }

    func stop() {
        finished = true
        if !started {
            started = true
            timer.resume()
        }
        timer.cancel()
    }

    private func makeBuffer(from start: Int, count: Int) -> AVAudioPCMBuffer {
        let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(count))!
        buffer.frameLength = AVAudioFrameCount(count)
        let channels = audio.channels
        audio.interleavedSamples.withUnsafeBufferPointer { samples in
            for channel in 0..<channels {
                let destination = buffer.floatChannelData![channel]
                for frame in 0..<count {
                    destination[frame] = samples[(start + frame) * channels + channel]
                }
            }
        }
        return buffer
    }
}
