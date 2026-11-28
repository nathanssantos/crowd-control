import AVFoundation
import Foundation
import HelperProtocol

final class PlayerFeeder {
    static let format = AVAudioFormat(
        commonFormat: .pcmFormatFloat32,
        sampleRate: Double(StreamFormat.sampleRate),
        channels: AVAudioChannelCount(StreamFormat.channels),
        interleaved: false
    )!
    static let chunkFrames = StreamFormat.sampleRate / 50
    static let chunksAhead = 3

    var onStarted: (() -> Void)?
    var onFinished: (() -> Void)?

    private let queue: DispatchQueue
    private var player: AVAudioPlayerNode?
    private var pending: [Float] = []
    private var pendingOffset = 0
    private var inFlight: [[Float]] = []
    private var generation = 0
    private(set) var streamOpen = false
    private var started = false

    init(queue: DispatchQueue) {
        self.queue = queue
    }

    var queuedFrames: Int { pendingCount + inFlight.reduce(0) { $0 + $1.count } }

    var isActive: Bool { streamOpen || queuedFrames > 0 }

    private var pendingCount: Int { pending.count - pendingOffset }

    func attach(_ player: AVAudioPlayerNode) {
        self.player = player
        generation += 1
        let carried = inFlight
        inFlight = []
        carried.forEach(schedule)
        pump()
    }

    func detach() {
        player = nil
        generation += 1
    }

    func openStream() {
        streamOpen = true
    }

    func append(_ samples: [Float]) {
        pending.append(contentsOf: samples)
        pump()
    }

    func closeStream() {
        streamOpen = false
        if !started, queuedFrames == 0 {
            onFinished?()
            return
        }
        pump()
        finishIfDrained()
    }

    func clear() {
        generation += 1
        pending = []
        pendingOffset = 0
        inFlight = []
        streamOpen = false
        started = false
    }

    private func pump() {
        guard player != nil else { return }
        while inFlight.count < PlayerFeeder.chunksAhead {
            let available = pendingCount
            guard available >= PlayerFeeder.chunkFrames || (!streamOpen && available > 0) else { break }
            let count = min(PlayerFeeder.chunkFrames, available)
            let chunk = Array(pending[pendingOffset..<pendingOffset + count])
            pendingOffset += count
            schedule(chunk)
        }
        if pendingOffset > 65_536 {
            pending.removeFirst(pendingOffset)
            pendingOffset = 0
        }
    }

    private func schedule(_ chunk: [Float]) {
        guard let player, let buffer = AVAudioPCMBuffer(pcmFormat: PlayerFeeder.format, frameCapacity: AVAudioFrameCount(chunk.count)) else { return }
        buffer.frameLength = AVAudioFrameCount(chunk.count)
        chunk.withUnsafeBufferPointer { source in
            buffer.floatChannelData![0].update(from: source.baseAddress!, count: chunk.count)
        }
        inFlight.append(chunk)
        let expected = generation
        let queue = self.queue
        player.scheduleBuffer(buffer, completionCallbackType: .dataConsumed) { [weak self] _ in
            queue.async { self?.consumed(generation: expected) }
        }
        if !started {
            started = true
            onStarted?()
        }
    }

    private func consumed(generation expected: Int) {
        guard expected == generation, !inFlight.isEmpty else { return }
        inFlight.removeFirst()
        pump()
        finishIfDrained()
    }

    private func finishIfDrained() {
        guard started, !streamOpen, inFlight.isEmpty, pendingCount == 0 else { return }
        started = false
        onFinished?()
    }
}
