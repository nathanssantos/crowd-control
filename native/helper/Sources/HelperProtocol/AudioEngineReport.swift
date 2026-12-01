import Foundation

public struct AudioStreamFormat: Equatable, Sendable {
    public let sampleRate: Double
    public let channels: Int

    public init(sampleRate: Double, channels: Int) {
        self.sampleRate = sampleRate
        self.channels = channels
    }

    public var isUsable: Bool { sampleRate > 0 && channels > 0 }

    public var description: String { "\(Int(sampleRate.rounded())) Hz x\(channels)" }

    public var json: JSONValue {
        ["sampleRate": .number(sampleRate), "channels": .number(Double(channels))]
    }
}

public enum BluetoothProfile: String, Equatable, Sendable {
    case music
    case call

    public static let lowestMusicSampleRate = 44_100.0

    public static func of(_ device: AudioDevice?, format: AudioStreamFormat?) -> BluetoothProfile? {
        guard device?.transport == .bluetooth, let format, format.isUsable else { return nil }
        return format.sampleRate < lowestMusicSampleRate ? .call : .music
    }
}

public struct AudioEndpoint: Equatable, Sendable {
    public let device: AudioDevice?
    public let format: AudioStreamFormat?

    public init(device: AudioDevice?, format: AudioStreamFormat?) {
        self.device = device
        self.format = format
    }

    public var profile: BluetoothProfile? { BluetoothProfile.of(device, format: format) }

    public var description: String {
        let name = device?.name ?? "the default device"
        let details = [
            device.map(\.transport.rawValue), profile.map { "\($0.rawValue) profile" },
            format.map(\.description),
        ].compactMap { $0 }
        return details.isEmpty ? name : "\(name) (\(details.joined(separator: ", ")))"
    }

    public var json: JSONValue {
        [
            "device": device?.json ?? .null,
            "format": format?.json ?? .null,
            "profile": .optional(profile?.rawValue),
        ]
    }
}

public enum AudioEngineRole: String, Equatable, Sendable {
    case output
    case input
    case voice
}

public struct AudioEngineReport: Equatable, Sendable {
    public let role: AudioEngineRole
    public let input: AudioEndpoint?
    public let output: AudioEndpoint?

    public init(role: AudioEngineRole, input: AudioEndpoint?, output: AudioEndpoint?) {
        self.role = role
        self.input = input
        self.output = output
    }

    public var logLine: String {
        let sides = [input.map { "input \($0.description)" }, output.map { "output \($0.description)" }]
        return "\(role.rawValue) engine started: \(sides.compactMap { $0 }.joined(separator: ", "))"
    }

    public var json: JSONValue {
        ["role": .string(role.rawValue), "input": input?.json ?? .null, "output": output?.json ?? .null]
    }
}

public struct AudioEngineFailure: Equatable, Sendable {
    public let role: AudioEngineRole
    public let message: String

    public init(role: AudioEngineRole, message: String) {
        self.role = role
        self.message = message
    }

    public var logLine: String { "\(role.rawValue) engine failed: \(message)" }

    public var json: JSONValue { ["role": .string(role.rawValue), "message": .string(message)] }
}
