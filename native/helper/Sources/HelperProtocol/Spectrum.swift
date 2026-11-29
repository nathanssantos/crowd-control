import Accelerate
import Foundation

public struct BandScale: Sendable, Equatable {
    public let floorDbfs: Double
    public let ceilingDbfs: Double

    public init(floorDbfs: Double, ceilingDbfs: Double) {
        self.floorDbfs = floorDbfs
        self.ceilingDbfs = ceilingDbfs
    }

    public func value(ofDbfs decibels: Double) -> Double {
        guard decibels > floorDbfs else { return 0 }
        return min(1, (decibels - floorDbfs) / (ceilingDbfs - floorDbfs))
    }
}

public enum SpectrumBands {
    public static let count = 24
    public static let lowestHz = 80.0
    public static let highestHz = 8_000.0
    public static let silentDbfs = -120.0
    public static let finestBinHz = 16.0

    public static let capture = BandScale(floorDbfs: -68, ceilingDbfs: -28)
    public static let playback = BandScale(floorDbfs: -72, ceilingDbfs: -22)

    static func mel(_ hertz: Double) -> Double {
        2_595 * log10(1 + hertz / 700)
    }

    static func hertz(_ mel: Double) -> Double {
        700 * (pow(10, mel / 2_595) - 1)
    }

    public static func edges() -> [Double] {
        let lowest = mel(lowestHz)
        let step = (mel(highestHz) - lowest) / Double(count)
        return (0...count).map { $0 == count ? highestHz : hertz(lowest + step * Double($0)) }
    }

    public static func windowSize(forSampleRate sampleRate: Double) -> Int {
        var size = 256
        while Double(size) < sampleRate / finestBinHz { size *= 2 }
        return size
    }
}

public struct SoundReading: Equatable, Sendable {
    public let rootMeanSquare: Double
    public let decibels: [Double]

    public static let silent = SoundReading(
        rootMeanSquare: 0,
        decibels: [Double](repeating: SpectrumBands.silentDbfs, count: SpectrumBands.count)
    )

    public func bands(_ scale: BandScale) -> [Double] {
        decibels.map(scale.value(ofDbfs:))
    }
}

public final class BandAnalyzer {
    public static let longestBurstSeconds = 0.5
    public static let holdSeconds = 0.05

    public let sampleRate: Double
    public let size: Int
    private let log2Size: vDSP_Length
    private let fft: FFTSetup
    private let window: [Float]
    private let windowEnergy: Float
    private let bins: [ClosedRange<Int>]
    private let capacity: Int
    private let longestLag: Int
    private var ring: [Float]
    private var written = 0
    private var position = 0.0
    private var lastAdd: UInt64?
    private var lastBurstFrames = 0
    private var lastTake: UInt64?
    private var playedUpTo = 0
    private var lastLevel = 0.0
    private var ordered: [Float]
    private var real: [Float]
    private var imaginary: [Float]
    private var power: [Float]

    public init(sampleRate: Double) {
        self.sampleRate = sampleRate
        size = SpectrumBands.windowSize(forSampleRate: sampleRate)
        log2Size = vDSP_Length(log2(Double(size)))
        fft = vDSP_create_fftsetup(log2Size, FFTRadix(kFFTRadix2))!
        var hann = [Float](repeating: 0, count: size)
        vDSP_hann_window(&hann, vDSP_Length(size), Int32(vDSP_HANN_NORM))
        window = hann
        var energy: Float = 0
        vDSP_svesq(hann, 1, &energy, vDSP_Length(size))
        windowEnergy = energy
        bins = BandAnalyzer.binRanges(sampleRate: sampleRate, size: size)
        longestLag = Int(sampleRate * BandAnalyzer.longestBurstSeconds)
        capacity = size + longestLag
        ring = [Float](repeating: 0, count: capacity)
        ordered = [Float](repeating: 0, count: size)
        real = [Float](repeating: 0, count: size / 2)
        imaginary = [Float](repeating: 0, count: size / 2)
        power = [Float](repeating: 0, count: size / 2)
    }

    deinit {
        vDSP_destroy_fftsetup(fft)
    }

    static func binRanges(sampleRate: Double, size: Int) -> [ClosedRange<Int>] {
        let binHz = sampleRate / Double(size)
        let lastBin = size / 2 - 1
        let edges = SpectrumBands.edges()
        return (0..<SpectrumBands.count).map { band in
            let first = max(1, Int((edges[band] / binHz).rounded(.up)))
            let last = min(lastBin, Int((edges[band + 1] / binHz).rounded(.up)) - 1)
            if first <= last { return first...last }
            let center = (edges[band] * edges[band + 1]).squareRoot()
            let nearest = min(lastBin, max(1, Int((center / binHz).rounded())))
            return nearest...nearest
        }
    }

    private func seconds(_ start: UInt64, _ end: UInt64) -> Double {
        end > start ? Double(end - start) / 1e9 : 0
    }

    private func arrived(count: Int, at uptime: UInt64) {
        if let lastAdd, seconds(lastAdd, uptime) <= Double(lastBurstFrames) / sampleRate + BandAnalyzer.holdSeconds {
            position = max(position, Double(written - longestLag))
        } else {
            position = Double(written)
            playedUpTo = written
        }
        written += count
        lastAdd = uptime
        lastBurstFrames = count
        if lastTake == nil || position >= Double(written - count) { lastTake = uptime }
    }

    public func add(_ samples: UnsafeBufferPointer<Float>, at uptime: UInt64 = uptimeNanoseconds()) {
        guard !samples.isEmpty else { return }
        let start = written
        arrived(count: samples.count, at: uptime)
        for (offset, sample) in samples.enumerated().suffix(capacity) {
            ring[(start + offset) % capacity] = sample
        }
    }

    public func add(_ samples: UnsafeBufferPointer<Int16>, at uptime: UInt64 = uptimeNanoseconds()) {
        guard !samples.isEmpty else { return }
        let start = written
        arrived(count: samples.count, at: uptime)
        for (offset, sample) in samples.enumerated().suffix(capacity) {
            ring[(start + offset) % capacity] = Float(sample) / 32768
        }
    }

    public func add(_ samples: [Float], at uptime: UInt64 = uptimeNanoseconds()) {
        samples.withUnsafeBufferPointer { add($0, at: uptime) }
    }

    public func takeReading(at uptime: UInt64 = uptimeNanoseconds()) -> SoundReading {
        guard let lastAdd else { return .silent }
        position += seconds(lastTake ?? uptime, uptime) * sampleRate
        position = min(Double(written), max(position, Double(written - longestLag)))
        lastTake = uptime
        let end = Int(position)
        let quiet = seconds(lastAdd, uptime) > Double(lastBurstFrames) / sampleRate + BandAnalyzer.holdSeconds
        guard !quiet else {
            playedUpTo = end
            lastLevel = 0
            return .silent
        }
        let start = max(playedUpTo, written - capacity)
        if end > start { lastLevel = rootMeanSquare(from: start, to: end) }
        playedUpTo = end
        return SoundReading(rootMeanSquare: lastLevel, decibels: decibels(endingAt: end))
    }

    public func takeDecibels(at uptime: UInt64 = uptimeNanoseconds()) -> [Double] {
        takeReading(at: uptime).decibels
    }

    public func take(scale: BandScale, at uptime: UInt64 = uptimeNanoseconds()) -> [Double] {
        takeReading(at: uptime).bands(scale)
    }

    private func rootMeanSquare(from start: Int, to end: Int) -> Double {
        var sum: Float = 0
        ring.withUnsafeBufferPointer { values in
            var index = start
            while index < end {
                let offset = index % capacity
                let run = min(end - index, capacity - offset)
                var part: Float = 0
                vDSP_svesq(values.baseAddress! + offset, 1, &part, vDSP_Length(run))
                sum += part
                index += run
            }
        }
        return (Double(sum) / Double(end - start)).squareRoot()
    }

    public func decibels() -> [Double] {
        decibels(endingAt: written)
    }

    private func decibels(endingAt end: Int) -> [Double] {
        for index in 0..<size {
            let sample = end - size + index
            ordered[index] = sample < 0 || sample < written - capacity ? 0 : ring[sample % capacity]
        }
        vDSP_vmul(ordered, 1, window, 1, &ordered, 1, vDSP_Length(size))
        let half = size / 2
        real.withUnsafeMutableBufferPointer { realPart in
            imaginary.withUnsafeMutableBufferPointer { imaginaryPart in
                var split = DSPSplitComplex(realp: realPart.baseAddress!, imagp: imaginaryPart.baseAddress!)
                ordered.withUnsafeBufferPointer { input in
                    input.baseAddress!.withMemoryRebound(to: DSPComplex.self, capacity: half) { pairs in
                        vDSP_ctoz(pairs, 2, &split, 1, vDSP_Length(half))
                    }
                }
                vDSP_fft_zrip(fft, &split, 1, log2Size, FFTDirection(kFFTDirection_Forward))
                vDSP_zvmags(&split, 1, &power, 1, vDSP_Length(half))
            }
        }
        let toMeanSquare = 2 / (4 * Float(size) * windowEnergy)
        return bins.map { range in
            var sum: Float = 0
            power.withUnsafeBufferPointer { values in
                vDSP_sve(values.baseAddress! + range.lowerBound, 1, &sum, vDSP_Length(range.count))
            }
            let meanSquare = Double(sum * toMeanSquare)
            guard meanSquare > 0 else { return SpectrumBands.silentDbfs }
            return max(SpectrumBands.silentDbfs, 10 * log10(meanSquare))
        }
    }

    public static func decibels(of samples: [Float], sampleRate: Double) -> [Double] {
        let analyzer = BandAnalyzer(sampleRate: sampleRate)
        analyzer.add(samples)
        return analyzer.decibels()
    }
}
