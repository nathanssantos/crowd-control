import Foundation

public struct FirstSoundWindow: Equatable, Sendable {
    public let waitNanoseconds: UInt64
    public let longestWaitNanoseconds: UInt64

    public static let wired = FirstSoundWindow(
        waitNanoseconds: 800_000_000, longestWaitNanoseconds: 1_600_000_000)
    public static let bluetooth = FirstSoundWindow(
        waitNanoseconds: 4_000_000_000, longestWaitNanoseconds: 6_000_000_000)

    public static func opening(_ devices: [AudioDevice?]) -> FirstSoundWindow {
        devices.contains { $0?.transport == .bluetooth } ? .bluetooth : .wired
    }
}

public struct FirstSoundSignals: Equatable, Sendable {
    public var soundArrived: Bool
    public var anyBuffer: Bool
    public var engineStopped: Bool

    public init(soundArrived: Bool, anyBuffer: Bool, engineStopped: Bool) {
        self.soundArrived = soundArrived
        self.anyBuffer = anyBuffer
        self.engineStopped = engineStopped
    }
}

public struct FirstSoundReport: Equatable, Sendable {
    public let waitedNanoseconds: UInt64
    public let engineRestarts: Int
    public let heardAnyBuffer: Bool

    public init(waitedNanoseconds: UInt64, engineRestarts: Int, heardAnyBuffer: Bool) {
        self.waitedNanoseconds = waitedNanoseconds
        self.engineRestarts = engineRestarts
        self.heardAnyBuffer = heardAnyBuffer
    }

    public func failureMessage(device: AudioDevice?, format: AudioStreamFormat?) -> String {
        let details = [device?.name, device?.transport.rawValue, format?.description].compactMap { $0 }
        let microphone = details.isEmpty ? "The microphone" : "The microphone (\(details.joined(separator: ", ")))"
        let seconds = String(format: "%.1f", Double(waitedNanoseconds) / 1e9)
        let heard =
            heardAnyBuffer
            ? "\(microphone) started but delivered only silence for \(seconds) s"
            : "\(microphone) started but delivered no audio in \(seconds) s"
        switch engineRestarts {
        case 0: return "\(heard)."
        case 1: return "\(heard), after 1 engine restart."
        default: return "\(heard), after \(engineRestarts) engine restarts."
        }
    }
}

public enum FirstSoundStep: Equatable, Sendable {
    case keepWaiting
    case restartEngine
    case arrived(FirstSoundReport)
    case failed(FirstSoundReport)
}

public struct FirstSoundWatch: Sendable {
    public static let maximumEngineRestarts = 3
    public static let restartSpacingNanoseconds: UInt64 = 200_000_000

    private let window: FirstSoundWindow
    private let startedAt: UInt64
    private var deadline: UInt64
    private var lastRestartAt: UInt64?
    public private(set) var engineRestarts = 0

    public init(window: FirstSoundWindow, startedAtNanoseconds: UInt64) {
        self.window = window
        startedAt = startedAtNanoseconds
        deadline = startedAtNanoseconds + window.waitNanoseconds
    }

    public func step(atNanoseconds now: UInt64, signals: FirstSoundSignals) -> FirstSoundStep {
        let report = FirstSoundReport(
            waitedNanoseconds: now - startedAt, engineRestarts: engineRestarts, heardAnyBuffer: signals.anyBuffer)
        if signals.soundArrived { return .arrived(report) }
        if now >= deadline { return .failed(report) }
        guard signals.engineStopped else { return .keepWaiting }
        guard engineRestarts < FirstSoundWatch.maximumEngineRestarts else { return .failed(report) }
        if let lastRestartAt, now - lastRestartAt < FirstSoundWatch.restartSpacingNanoseconds { return .keepWaiting }
        return .restartEngine
    }

    public mutating func engineRestarted(atNanoseconds now: UInt64) {
        engineRestarts += 1
        lastRestartAt = now
        deadline = min(startedAt + window.longestWaitNanoseconds, max(deadline, now + window.waitNanoseconds))
    }
}

public enum EngineStartAttempts {
    public static let budgetNanoseconds: UInt64 = 10_000_000_000

    public static func mayBegin(firstAttemptAtNanoseconds first: UInt64, nowNanoseconds now: UInt64) -> Bool {
        now - first < budgetNanoseconds
    }
}

public struct CaptureFirstAudio: Equatable, Sendable {
    public let afterNanoseconds: UInt64
    public let attempts: Int
    public let engineRestarts: Int
    public let input: AudioDevice?
    public let inputFormat: AudioStreamFormat?
    public let engine: CaptureEngineOrigin?

    public init(
        afterNanoseconds: UInt64, attempts: Int, engineRestarts: Int, input: AudioDevice?,
        inputFormat: AudioStreamFormat?, engine: CaptureEngineOrigin? = nil
    ) {
        self.afterNanoseconds = afterNanoseconds
        self.attempts = attempts
        self.engineRestarts = engineRestarts
        self.input = input
        self.inputFormat = inputFormat
        self.engine = engine
    }

    public var json: JSONValue {
        [
            "afterMs": .number((Double(afterNanoseconds) / 1e6).rounded()),
            "attempts": .number(Double(attempts)),
            "engineRestarts": .number(Double(engineRestarts)),
            "input": input?.json ?? .null,
            "inputFormat": inputFormat?.json ?? .null,
            "engine": engine.map { .string($0.rawValue) } ?? .null,
        ]
    }
}
