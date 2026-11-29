import AVFoundation
import Foundation
import HelperProtocol
import os

struct SpeechMark {
    enum Kind: Equatable {
        case started
        case finished
        case stopped
    }

    let kind: Kind
    let speech: String
    let sampleRate: Int
    let outputUptimeNanoseconds: UInt64
    let clock: String
    let playedFrames: Int
    let offlineSinkFrame: Int?
}

final class SpeechSource {
    static let sampleRate = 48_000.0
    static let format = AVAudioFormat(standardFormatWithSampleRate: sampleRate, channels: 1)!

    private struct Segment {
        let speech: String
        let sampleRate: Int
        let startAbsolute: Int
        var endAbsolute: Int?
        var started = false
        var playedFrames = 0
    }

    private var lock = os_unfair_lock()
    private var chunks: [[Float]] = []
    private var chunkOffset = 0
    private var retiredChunks: [[Float]] = []
    private var writtenAbsolute = 0
    private var readAbsolute = 0
    private var segments: [Segment] = []
    private var pendingStop: Segment?
    private var marks: [SpeechMark] = []
    private var pulledFrames = 0
    private var offlineEpochNanoseconds: UInt64?
    private var offlineSinkFrames = 0
    private var activeGeneration = 0
    private var nextGeneration = 0

    func makeNode() -> (node: AVAudioSourceNode, generation: Int) {
        let generation = withLock { () -> Int in
            nextGeneration += 1
            return nextGeneration
        }
        let node = AVAudioSourceNode(format: SpeechSource.format) {
            [unowned self] isSilence, timestamp, frameCount, bufferList in
            self.render(
                generation: generation,
                request: RenderRequest(
                    isSilence: isSilence, timestamp: timestamp, frameCount: Int(frameCount), bufferList: bufferList))
        }
        return (node, generation)
    }

    func activate(generation: Int) {
        withLock {
            activeGeneration = generation
            pulledFrames = 0
        }
    }

    func useOfflineClock(epochNanoseconds: UInt64, sinkFrames: Int) {
        withLock {
            offlineEpochNanoseconds = epochNanoseconds
            pulledFrames = 0
            offlineSinkFrames = sinkFrames
        }
    }

    func skipOfflineFrames(_ frames: Int) {
        withLock {
            pulledFrames += frames
            offlineSinkFrames += frames
        }
    }

    func openSpeech(_ speech: String, sampleRate: Int) {
        withLock { segments.append(Segment(speech: speech, sampleRate: sampleRate, startAbsolute: writtenAbsolute)) }
    }

    func append(_ samples: [Float]) {
        guard !samples.isEmpty else { return }
        withLock {
            guard segments.last?.endAbsolute == nil, !segments.isEmpty else { return }
            chunks.append(samples)
            writtenAbsolute += samples.count
            retiredChunks.removeAll()
        }
    }

    func closeSpeech() -> Bool {
        withLock {
            guard let last = segments.indices.last, segments[last].endAbsolute == nil else { return false }
            if segments[last].startAbsolute == writtenAbsolute {
                segments.removeLast()
                return true
            }
            segments[last].endAbsolute = writtenAbsolute
            return false
        }
    }

    func stop() -> String? {
        withLock {
            let current = segments.first
            if let current, current.started { pendingStop = current }
            chunks.removeAll()
            chunkOffset = 0
            readAbsolute = writtenAbsolute
            segments.removeAll()
            return current?.speech
        }
    }

    func drainMarks() -> [SpeechMark] {
        withLock {
            defer { marks.removeAll() }
            return marks
        }
    }

    var currentSpeech: String? { withLock { segments.first?.speech } }

    var queuedFrames: Int { withLock { writtenAbsolute - readAbsolute } }

    var isActive: Bool { withLock { !segments.isEmpty || pendingStop != nil } }

    private func withLock<Value>(_ body: () -> Value) -> Value {
        os_unfair_lock_lock(&lock)
        defer { os_unfair_lock_unlock(&lock) }
        return body()
    }

    private func render(generation: Int, request: RenderRequest) -> OSStatus {
        let buffers = UnsafeMutableAudioBufferListPointer(request.bufferList)
        guard let output = buffers.first?.mData?.assumingMemoryBound(to: Float.self) else { return noErr }
        output.initialize(repeating: 0, count: request.frameCount)
        guard os_unfair_lock_trylock(&lock) else {
            request.isSilence.pointee = true
            return noErr
        }
        defer { os_unfair_lock_unlock(&lock) }
        guard generation == activeGeneration else {
            request.isSilence.pointee = true
            return noErr
        }
        let cycle = cycleClock(request.timestamp.pointee)
        pulledFrames += request.frameCount
        if let stopped = pendingStop {
            pendingStop = nil
            marks.append(mark(.stopped, stopped, at: RenderPosition(cycle: cycle, offset: 0)))
        }
        var offset = 0
        while offset < request.frameCount, !segments.isEmpty {
            let segmentEnd = segments[0].endAbsolute ?? writtenAbsolute
            let available = segmentEnd - readAbsolute
            if available == 0 {
                guard segments[0].endAbsolute != nil else { break }
                let finished = segments.removeFirst()
                if finished.started {
                    marks.append(mark(.finished, finished, at: RenderPosition(cycle: cycle, offset: offset)))
                }
                continue
            }
            if !segments[0].started {
                segments[0].started = true
                marks.append(mark(.started, segments[0], at: RenderPosition(cycle: cycle, offset: offset)))
            }
            let count = min(request.frameCount - offset, available)
            copy(count, into: output + offset)
            segments[0].playedFrames += count
            offset += count
        }
        if let first = segments.first, first.endAbsolute == readAbsolute, first.started {
            let finished = segments.removeFirst()
            marks.append(mark(.finished, finished, at: RenderPosition(cycle: cycle, offset: offset)))
        }
        request.isSilence.pointee = ObjCBool(offset == 0)
        return noErr
    }

    private func copy(_ count: Int, into destination: UnsafeMutablePointer<Float>) {
        var copied = 0
        while copied < count, let head = chunks.first {
            let take = min(count - copied, head.count - chunkOffset)
            head.withUnsafeBufferPointer { source in
                (destination + copied).update(from: source.baseAddress! + chunkOffset, count: take)
            }
            copied += take
            chunkOffset += take
            if chunkOffset == head.count {
                retiredChunks.append(chunks.removeFirst())
                chunkOffset = 0
            }
        }
        readAbsolute += copied
    }

    private struct CycleClock {
        let startNanoseconds: UInt64
        let clock: String
        let sinkFrame: Int?
    }

    private struct RenderPosition {
        let cycle: CycleClock
        let offset: Int
    }

    private struct RenderRequest {
        let isSilence: UnsafeMutablePointer<ObjCBool>
        let timestamp: UnsafePointer<AudioTimeStamp>
        let frameCount: Int
        let bufferList: UnsafeMutablePointer<AudioBufferList>
    }

    private func cycleClock(_ timestamp: AudioTimeStamp) -> CycleClock {
        if let epoch = offlineEpochNanoseconds {
            let start = epoch + UInt64(Double(pulledFrames) / SpeechSource.sampleRate * 1e9)
            return CycleClock(
                startNanoseconds: start, clock: "offlineRender", sinkFrame: offlineSinkFrames + pulledFrames)
        }
        if timestamp.mFlags.contains(.hostTimeValid) {
            return CycleClock(
                startNanoseconds: UInt64(AVAudioTime.seconds(forHostTime: timestamp.mHostTime) * 1e9),
                clock: "renderHostTime", sinkFrame: nil)
        }
        return CycleClock(startNanoseconds: uptimeNanoseconds(), clock: "renderCallback", sinkFrame: nil)
    }

    private func mark(_ kind: SpeechMark.Kind, _ segment: Segment, at position: RenderPosition) -> SpeechMark {
        let cycle = position.cycle
        let offset = position.offset
        return SpeechMark(
            kind: kind,
            speech: segment.speech,
            sampleRate: segment.sampleRate,
            outputUptimeNanoseconds: cycle.startNanoseconds + UInt64(Double(offset) / SpeechSource.sampleRate * 1e9),
            clock: cycle.clock,
            playedFrames: segment.playedFrames,
            offlineSinkFrame: cycle.sinkFrame.map { $0 + offset }
        )
    }
}

final class StreamResampler {
    private let converter: AVAudioConverter
    private let inputFormat: AVAudioFormat
    private var ended = false

    init?(inputSampleRate: Int) {
        guard let input = AVAudioFormat(standardFormatWithSampleRate: Double(inputSampleRate), channels: 1),
            let converter = AVAudioConverter(from: input, to: SpeechSource.format)
        else { return nil }
        converter.sampleRateConverterQuality = AVAudioQuality.max.rawValue
        inputFormat = input
        self.converter = converter
    }

    func process(_ samples: [Float]) -> [Float] {
        guard !samples.isEmpty,
            let buffer = AVAudioPCMBuffer(pcmFormat: inputFormat, frameCapacity: AVAudioFrameCount(samples.count))
        else { return [] }
        buffer.frameLength = AVAudioFrameCount(samples.count)
        samples.withUnsafeBufferPointer {
            buffer.floatChannelData![0].update(from: $0.baseAddress!, count: samples.count)
        }
        return convert(buffer)
    }

    func finish() -> [Float] {
        guard !ended else { return [] }
        ended = true
        return convert(nil)
    }

    private func convert(_ buffer: AVAudioPCMBuffer?) -> [Float] {
        let ratio = SpeechSource.sampleRate / inputFormat.sampleRate
        let inputFrames = Double(buffer?.frameLength ?? 0)
        let capacity = AVAudioFrameCount((inputFrames * ratio).rounded(.up)) + 256
        var converted: [Float] = []
        var supplied = false
        while let output = AVAudioPCMBuffer(pcmFormat: SpeechSource.format, frameCapacity: capacity) {
            var error: NSError?
            let status = converter.convert(to: output, error: &error) { _, status in
                guard let buffer, !supplied else {
                    status.pointee = buffer == nil ? .endOfStream : .noDataNow
                    return nil
                }
                supplied = true
                status.pointee = .haveData
                return buffer
            }
            guard error == nil, status != .error else { break }
            if output.frameLength > 0, let channel = output.floatChannelData {
                converted += UnsafeBufferPointer(start: channel[0], count: Int(output.frameLength))
            }
            if output.frameLength < output.frameCapacity { break }
        }
        return converted
    }
}
