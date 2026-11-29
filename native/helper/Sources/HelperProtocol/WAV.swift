import Foundation

public struct WAVError: Error, Equatable, CustomStringConvertible {
    public let description: String
    public init(_ description: String) { self.description = description }
}

public struct WAVAudio: Equatable, Sendable {
    public let sampleRate: Int
    public let channels: Int
    public let interleavedSamples: [Float]

    public init(sampleRate: Int, channels: Int, interleavedSamples: [Float]) {
        self.sampleRate = sampleRate
        self.channels = channels
        self.interleavedSamples = interleavedSamples
    }

    public var frameCount: Int { channels == 0 ? 0 : interleavedSamples.count / channels }

    public var durationSeconds: Double { sampleRate == 0 ? 0 : Double(frameCount) / Double(sampleRate) }

    private struct ChunkFormat {
        let code: UInt16
        let channels: Int
        let sampleRate: Int
        let bits: Int
    }

    private static let formatPCM: UInt16 = 1
    private static let formatFloat: UInt16 = 3
    private static let formatExtensible: UInt16 = 0xFFFE

    public static func parse(_ data: Data) throws -> WAVAudio {
        let bytes = [UInt8](data)
        guard bytes.count >= 12, fourCC(bytes, 0) == "RIFF", fourCC(bytes, 8) == "WAVE" else {
            throw WAVError("not a RIFF/WAVE file")
        }
        var offset = 12
        var format: ChunkFormat?
        while offset + 8 <= bytes.count {
            let identifier = fourCC(bytes, offset)
            let size = Int(readUInt32(bytes, offset + 4))
            let body = offset + 8
            guard body + size <= bytes.count || identifier == "data" else {
                throw WAVError("chunk '\(identifier)' is truncated")
            }
            if identifier == "fmt " {
                guard size >= 16 else { throw WAVError("fmt chunk is too short") }
                var code = readUInt16(bytes, body)
                let channels = Int(readUInt16(bytes, body + 2))
                let sampleRate = Int(readUInt32(bytes, body + 4))
                let bits = Int(readUInt16(bytes, body + 14))
                if code == formatExtensible, size >= 26 { code = readUInt16(bytes, body + 24) }
                format = ChunkFormat(code: code, channels: channels, sampleRate: sampleRate, bits: bits)
            } else if identifier == "data" {
                guard let format else { throw WAVError("data chunk comes before fmt chunk") }
                let end = min(bytes.count, body + size)
                let samples = try decodeSamples(bytes[body..<end], code: format.code, bits: format.bits)
                guard format.channels > 0, format.sampleRate > 0 else {
                    throw WAVError("invalid channel count or sample rate")
                }
                let usable = samples.count - samples.count % format.channels
                return WAVAudio(
                    sampleRate: format.sampleRate, channels: format.channels,
                    interleavedSamples: Array(samples[0..<usable]))
            }
            offset = body + size + (size % 2)
        }
        throw WAVError("no data chunk")
    }

    public func encodedInt16() -> Data {
        var data = WAVHeader.int16(sampleRate: sampleRate, channels: channels, dataBytes: interleavedSamples.count * 2)
        data.append(PCM.int16LittleEndianData(from: interleavedSamples))
        return data
    }

    private static func decodeSamples(_ slice: ArraySlice<UInt8>, code: UInt16, bits: Int) throws -> [Float] {
        let bytes = Array(slice)
        switch (code, bits) {
        case (formatPCM, 16):
            return stride(from: 0, to: bytes.count - 1, by: 2).map { index in
                Float(Int16(bitPattern: UInt16(bytes[index]) | UInt16(bytes[index + 1]) << 8)) / 32768
            }
        case (formatPCM, 24):
            return stride(from: 0, to: bytes.count - 2, by: 3).map { index in
                let raw = Int32(bytes[index]) | Int32(bytes[index + 1]) << 8 | Int32(bytes[index + 2]) << 16
                let signed = (raw << 8) >> 8
                return Float(signed) / 8_388_608
            }
        case (formatFloat, 32):
            return stride(from: 0, to: bytes.count - 3, by: 4).map { index in
                Float(bitPattern: readUInt32(bytes, index))
            }
        default:
            throw WAVError("unsupported sample format \(code) with \(bits) bits")
        }
    }

    private static func fourCC(_ bytes: [UInt8], _ offset: Int) -> String {
        guard offset + 4 <= bytes.count else { return "" }
        return String(bytes: bytes[offset..<offset + 4], encoding: .ascii) ?? ""
    }

    private static func readUInt16(_ bytes: [UInt8], _ offset: Int) -> UInt16 {
        UInt16(bytes[offset]) | UInt16(bytes[offset + 1]) << 8
    }

    private static func readUInt32(_ bytes: [UInt8], _ offset: Int) -> UInt32 {
        UInt32(bytes[offset]) | UInt32(bytes[offset + 1]) << 8 | UInt32(bytes[offset + 2]) << 16 | UInt32(
            bytes[offset + 3]) << 24
    }
}

public enum WAVHeader {
    public static let size = 44

    public static func int16(sampleRate: Int, channels: Int, dataBytes: Int) -> Data {
        var data = Data()
        func append(_ text: String) { data.append(contentsOf: Array(text.utf8)) }
        func append32(_ value: UInt32) { withUnsafeBytes(of: value.littleEndian) { data.append(contentsOf: $0) } }
        func append16(_ value: UInt16) { withUnsafeBytes(of: value.littleEndian) { data.append(contentsOf: $0) } }
        append("RIFF")
        append32(UInt32(36 + dataBytes))
        append("WAVE")
        append("fmt ")
        append32(16)
        append16(1)
        append16(UInt16(channels))
        append32(UInt32(sampleRate))
        append32(UInt32(sampleRate * channels * 2))
        append16(UInt16(channels * 2))
        append16(16)
        append("data")
        append32(UInt32(dataBytes))
        return data
    }
}

public final class WAVFileWriter {
    private let handle: FileHandle
    private let sampleRate: Int
    private let channels: Int
    private var dataBytes = 0

    public init(url: URL, sampleRate: Int, channels: Int) throws {
        FileManager.default.createFile(
            atPath: url.path, contents: WAVHeader.int16(sampleRate: sampleRate, channels: channels, dataBytes: 0))
        handle = try FileHandle(forWritingTo: url)
        self.sampleRate = sampleRate
        self.channels = channels
        try handle.seekToEnd()
    }

    public func append(interleaved samples: [Float]) throws {
        guard !samples.isEmpty else { return }
        try handle.write(contentsOf: PCM.int16LittleEndianData(from: samples))
        dataBytes += samples.count * 2
        let header = WAVHeader.int16(sampleRate: sampleRate, channels: channels, dataBytes: dataBytes)
        try handle.seek(toOffset: 0)
        try handle.write(contentsOf: header)
        try handle.seekToEnd()
    }

    public func close() {
        try? handle.close()
    }
}

public struct SineTone: Sendable {
    public let frequency: Double
    public let amplitude: Float

    public init(frequency: Double, amplitude: Float) {
        self.frequency = frequency
        self.amplitude = amplitude
    }

    public func samples(seconds: Double, sampleRate: Int, channels: Int = 1) -> [Float] {
        let frames = Int(seconds * Double(sampleRate))
        var samples = [Float](repeating: 0, count: frames * channels)
        for frame in 0..<frames {
            let value = amplitude * Float(sin(2 * Double.pi * frequency * Double(frame) / Double(sampleRate)))
            for channel in 0..<channels { samples[frame * channels + channel] = value }
        }
        return samples
    }
}

public enum Signal {
    public static func tone(frequency: Double, amplitude: Float, seconds: Double, sampleRate: Int) -> [Float] {
        SineTone(frequency: frequency, amplitude: amplitude).samples(seconds: seconds, sampleRate: sampleRate)
    }

    public static func silence(seconds: Double, sampleRate: Int, channels: Int = 1) -> [Float] {
        [Float](repeating: 0, count: Int(seconds * Double(sampleRate)) * channels)
    }

    static let syllablesPerSecond = 4.0
    static let vowelFormants: [(first: Double, second: Double)] = [
        (700, 1_200), (300, 2_300), (500, 900), (400, 2_000),
    ]
    static let highestHarmonicHz = 7_600.0

    public static func speechLike(amplitude: Float, seconds: Double, sampleRate: Int) -> [Float] {
        let frames = Int(seconds * Double(sampleRate))
        let rate = Double(sampleRate)
        let highest = min(highestHarmonicHz, rate / 2 - 200)
        var samples = [Float](repeating: 0, count: frames)
        var phase = 0.0
        var noise: UInt32 = 20_261_129
        var previousNoise = 0.0
        for frame in 0..<frames {
            let time = Double(frame) / rate
            let syllable = Int(time * syllablesPerSecond)
            let withinSyllable = time * syllablesPerSecond - Double(syllable)
            let fundamental = 135 + 25 * sin(2 * Double.pi * 0.7 * time)
            phase += fundamental / rate
            let formants = vowelFormants[syllable % vowelFormants.count]
            let voicedEnvelope = syllable % 5 == 4 ? 0 : pow(sin(Double.pi * min(1, withinSyllable / 0.8)), 2)
            var voiced = 0.0
            if voicedEnvelope > 0 {
                var harmonic = 1
                while Double(harmonic) * fundamental < highest {
                    let frequency = Double(harmonic) * fundamental
                    let first = exp(-pow((frequency - formants.first) / 160, 2))
                    let second = exp(-pow((frequency - formants.second) / 320, 2))
                    let weight = (1 + 6 * first + 4 * second) / Double(harmonic)
                    voiced += weight * sin(2 * Double.pi * phase * Double(harmonic))
                    harmonic += 1
                }
            }
            noise = noise &* 1_664_525 &+ 1_013_904_223
            let white = Double(noise) / Double(UInt32.max) * 2 - 1
            let hiss = white - previousNoise
            previousNoise = white
            let fricativeEnvelope = syllable % 3 == 2 && withinSyllable > 0.75 ? 1.0 : 0.0
            samples[frame] = amplitude * Float(0.12 * voiced * voicedEnvelope + 0.35 * hiss * fricativeEnvelope)
        }
        return samples
    }
}
