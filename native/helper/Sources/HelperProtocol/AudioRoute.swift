public enum AudioTransport: String, Sendable {
    case builtIn
    case bluetooth
    case usb
    case virtual
    case aggregate
    case hdmi
    case displayPort
    case airPlay
    case other
}

public struct AudioDevice: Equatable, Sendable {
    public let id: String
    public let name: String
    public let transport: AudioTransport

    public init(id: String, name: String, transport: AudioTransport) {
        self.id = id
        self.name = name
        self.transport = transport
    }

    public var json: JSONValue {
        ["id": .string(id), "name": .string(name), "transport": .string(transport.rawValue)]
    }
}

public struct AudioRoute: Equatable, Sendable {
    public var input: AudioDevice?
    public var output: AudioDevice?

    public init(input: AudioDevice?, output: AudioDevice?) {
        self.input = input
        self.output = output
    }

    public var usesBluetooth: Bool {
        [input, output].contains { $0?.transport == .bluetooth }
    }

    public var json: JSONValue {
        ["input": input?.json ?? .null, "output": output?.json ?? .null]
    }
}

public struct EngineSideUse: Equatable, Sendable {
    public var wanted: Bool
    public var running: Bool

    public init(wanted: Bool, running: Bool) {
        self.wanted = wanted
        self.running = running
    }

    public static let unused = EngineSideUse(wanted: false, running: false)
    public static let healthy = EngineSideUse(wanted: true, running: true)
    public static let interrupted = EngineSideUse(wanted: true, running: false)
}

public struct EngineUse: Equatable, Sendable {
    public var input: EngineSideUse
    public var output: EngineSideUse
    public var settling: Bool

    public init(input: EngineSideUse, output: EngineSideUse, settling: Bool = false) {
        self.input = input
        self.output = output
        self.settling = settling
    }

    public static let idle = EngineUse(input: .unused, output: .unused)
}

public enum RouteFollowStep: Equatable, Sendable {
    case nothingToDo
    case rebuild
    case waitForDevice
    case checkAgainLater
}

public struct RouteFollowCheck: Equatable, Sendable {
    public let builtOn: AudioRoute
    public let now: AudioRoute
    public let use: EngineUse

    public init(builtOn: AudioRoute, now: AudioRoute, use: EngineUse) {
        self.builtOn = builtOn
        self.now = now
        self.use = use
    }

    public var step: RouteFollowStep {
        if use.settling { return .checkAgainLater }
        let inputMoved = use.input.running && builtOn.input?.id != now.input?.id
        let outputMoved = use.output.running && builtOn.output?.id != now.output?.id
        let inputMissing = use.input.wanted && !use.input.running
        let outputMissing = use.output.wanted && !use.output.running
        guard inputMoved || outputMoved || inputMissing || outputMissing else { return .nothingToDo }
        let noDevice = (use.input.wanted && now.input == nil) || (use.output.wanted && now.output == nil)
        return noDevice ? .waitForDevice : .rebuild
    }
}

public struct RebuildPacing: Sendable {
    public static let delaysSeconds: [Double] = [0.25, 0.5, 1, 2, 4, 8]
    public static let quietSeconds = 10.0

    private var streak = 0
    private var lastRebuildAtSeconds: Double?

    public init() {}

    public mutating func delayForTrigger(atSeconds now: Double, routeChanged: Bool) -> Double {
        let quiet = lastRebuildAtSeconds.map { now - $0 >= RebuildPacing.quietSeconds } ?? true
        if routeChanged || quiet { streak = 0 }
        return RebuildPacing.delaysSeconds[min(streak, RebuildPacing.delaysSeconds.count - 1)]
    }

    public mutating func rebuilt(atSeconds now: Double) {
        streak += 1
        lastRebuildAtSeconds = now
    }
}
