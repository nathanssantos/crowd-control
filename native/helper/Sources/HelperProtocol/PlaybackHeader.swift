import Foundation

public struct PlaybackHeader: Equatable, Sendable {
    public static let magic = Array("CCPCM/1 ".utf8)
    public static let maximumBytes = 128
    public static let defaultSampleRate = 16_000
    public static let sampleRates = [16_000, 24_000]
    private static let speechCharacters = Set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._-")

    public let sampleRate: Int
    public let speech: String?

    public init(sampleRate: Int = PlaybackHeader.defaultSampleRate, speech: String? = nil) {
        self.sampleRate = sampleRate
        self.speech = speech
    }

    public enum Detection: Equatable {
        case needMoreBytes
        case raw
        case header(PlaybackHeader, consumedBytes: Int)
        case invalid(String)
    }

    public static func detect(_ prefix: Data, streamEnded: Bool = false) -> Detection {
        let bytes = [UInt8](prefix.prefix(maximumBytes + 1))
        let compared = min(bytes.count, magic.count)
        guard Array(bytes[0..<compared]) == Array(magic[0..<compared]) else { return .raw }
        guard bytes.count >= magic.count else { return streamEnded ? .raw : .needMoreBytes }
        guard let newline = bytes.firstIndex(of: 0x0A) else {
            if bytes.count > maximumBytes || streamEnded {
                return .invalid("the header has no newline within \(maximumBytes) bytes")
            }
            return .needMoreBytes
        }
        guard newline < maximumBytes else { return .invalid("the header is longer than \(maximumBytes) bytes") }
        guard let line = String(bytes: bytes[magic.count..<newline], encoding: .utf8) else {
            return .invalid("the header is not UTF-8 text")
        }
        switch parseFields(line) {
        case .success(let header): return .header(header, consumedBytes: newline + 1)
        case .failure(let reason): return .invalid(reason.description)
        }
    }

    public var line: Data {
        var fields = ["rate=\(sampleRate)"]
        if let speech { fields.append("speech=\(speech)") }
        return Data(PlaybackHeader.magic) + Data((fields.joined(separator: " ") + "\n").utf8)
    }

    private struct Reason: Error, CustomStringConvertible {
        let description: String
    }

    private static func parseFields(_ line: String) -> Result<PlaybackHeader, Reason> {
        var sampleRate = defaultSampleRate
        var speech: String?
        for field in line.split(separator: " ", omittingEmptySubsequences: false) {
            let parts = field.split(separator: "=", maxSplits: 1, omittingEmptySubsequences: false)
            guard parts.count == 2 else { return .failure(Reason(description: "field '\(field)' is not key=value")) }
            let value = String(parts[1])
            switch parts[0] {
            case "rate":
                guard let rate = Int(value), sampleRates.contains(rate) else {
                    return .failure(
                        Reason(
                            description: "rate must be one of \(sampleRates.map(String.init).joined(separator: ", "))"))
                }
                sampleRate = rate
            case "speech":
                guard (1...64).contains(value.count), value.allSatisfy(speechCharacters.contains) else {
                    return .failure(Reason(description: "speech must be 1 to 64 characters from A-Z a-z 0-9 . _ -"))
                }
                speech = value
            default:
                return .failure(Reason(description: "unknown field '\(parts[0])'"))
            }
        }
        return .success(PlaybackHeader(sampleRate: sampleRate, speech: speech))
    }
}
