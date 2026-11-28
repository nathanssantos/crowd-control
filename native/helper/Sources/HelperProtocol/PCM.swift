import Foundation

public enum StreamFormat {
    public static let sampleRate = 16_000
    public static let channels = 1
    public static let bytesPerSample = 2
    public static let encoding = "s16le"

    public static var json: JSONValue {
        ["encoding": .string(encoding), "sampleRate": .number(sampleRate), "channels": .number(channels)]
    }

    public static func bytes(forMilliseconds milliseconds: Double) -> Int {
        Int(Double(sampleRate) * milliseconds / 1000) * bytesPerSample
    }
}

public enum PCM {
    public static func int16LittleEndianData(from samples: [Float]) -> Data {
        var data = Data(count: samples.count * 2)
        data.withUnsafeMutableBytes { raw in
            let output = raw.bindMemory(to: Int16.self)
            for (index, sample) in samples.enumerated() {
                output[index] = Int16(littleEndian: int16(from: sample))
            }
        }
        return data
    }

    public static func int16(from sample: Float) -> Int16 {
        let clipped = max(-1, min(1, sample))
        return Int16((clipped * 32767).rounded())
    }

    public static func floats(fromInt16LittleEndian data: Data) -> [Float] {
        let count = data.count / 2
        var samples = [Float](repeating: 0, count: count)
        data.withUnsafeBytes { raw in
            for index in 0..<count {
                let value = Int16(littleEndian: raw.loadUnaligned(fromByteOffset: index * 2, as: Int16.self))
                samples[index] = Float(value) / 32768
            }
        }
        return samples
    }

    public static func rootMeanSquare(_ samples: [Float]) -> Double {
        var accumulator = LevelAccumulator()
        accumulator.add(samples)
        return accumulator.rootMeanSquare
    }

    public static func decibelsFullScale(rootMeanSquare value: Double) -> Double {
        guard value > 0 else { return -120 }
        return max(-120, 20 * log10(value))
    }
}

public struct LevelAccumulator: Sendable {
    public private(set) var sumOfSquares: Double = 0
    public private(set) var sampleCount: Int = 0

    public init() {}

    public mutating func add(_ samples: [Float]) {
        samples.withUnsafeBufferPointer { add($0) }
    }

    public mutating func add(_ samples: UnsafeBufferPointer<Float>) {
        var sum: Double = 0
        for sample in samples { sum += Double(sample) * Double(sample) }
        sumOfSquares += sum
        sampleCount += samples.count
    }

    public mutating func add(_ samples: UnsafeBufferPointer<Int16>) {
        var sum: Double = 0
        for sample in samples {
            let normalized = Double(sample) / 32768
            sum += normalized * normalized
        }
        sumOfSquares += sum
        sampleCount += samples.count
    }

    public var rootMeanSquare: Double {
        sampleCount == 0 ? 0 : (sumOfSquares / Double(sampleCount)).squareRoot()
    }

    public mutating func take() -> Double {
        let value = rootMeanSquare
        self = LevelAccumulator()
        return value
    }
}
