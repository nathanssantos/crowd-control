import Foundation
import HelperProtocol
import Testing

@Suite struct WAVFiles {
    @Test func anInt16FileRoundTrips() throws {
        let audio = WAVAudio(sampleRate: 48_000, channels: 2, interleavedSamples: [0, 0.5, -0.5, 0.25])
        let parsed = try WAVAudio.parse(audio.encodedInt16())
        #expect(parsed.sampleRate == 48_000)
        #expect(parsed.channels == 2)
        #expect(parsed.frameCount == 2)
        #expect(abs(parsed.interleavedSamples[1] - 0.5) < 0.0001)
    }

    @Test func aFloatFileIsRead() throws {
        var data = WAVHeader.int16(sampleRate: 16_000, channels: 1, dataBytes: 8)
        data.replaceSubrange(20..<22, with: [3, 0])
        data.replaceSubrange(34..<36, with: [32, 0])
        for value: Float in [0.25, -0.75] {
            withUnsafeBytes(of: value.bitPattern.littleEndian) { data.append(contentsOf: $0) }
        }
        #expect(try WAVAudio.parse(data).interleavedSamples == [0.25, -0.75])
    }

    @Test func somethingThatIsNotAWAVIsRefused() {
        #expect(throws: WAVError.self) { try WAVAudio.parse(Data("hello world, not riff".utf8)) }
    }

    @Test func aTruncatedChunkWhoseIdIsNotASCIIIsReportedWithoutReplacementCharacters() {
        var data = Data("RIFF".utf8)
        data.append(contentsOf: [0, 0, 0, 0])
        data.append(Data("WAVE".utf8))
        data.append(contentsOf: [0xFF, 0xFE, 0x41, 0x42, 0xFF, 0, 0, 0])
        #expect(throws: WAVError("chunk '' is truncated")) { try WAVAudio.parse(data) }
    }

    @Test func theFileWriterKeepsTheHeaderSizesRight() throws {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("writer-\(UUID().uuidString).wav")
        defer { try? FileManager.default.removeItem(at: url) }
        let writer = try WAVFileWriter(url: url, sampleRate: 8_000, channels: 1)
        try writer.append(interleaved: [0.1, 0.2])
        try writer.append(interleaved: [0.3])
        writer.close()
        let parsed = try WAVAudio.parse(Data(contentsOf: url))
        #expect(parsed.frameCount == 3)
    }
}
