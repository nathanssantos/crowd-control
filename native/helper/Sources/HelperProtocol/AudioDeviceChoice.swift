public struct AudioDeviceCatalog: Equatable, Sendable {
    public var defaults: AudioRoute
    public var inputs: [AudioDevice]
    public var outputs: [AudioDevice]

    public init(defaults: AudioRoute, inputs: [AudioDevice], outputs: [AudioDevice]) {
        self.defaults = defaults
        self.inputs = AudioDeviceCatalog.including(defaults.input, in: inputs)
        self.outputs = AudioDeviceCatalog.including(defaults.output, in: outputs)
    }

    public init(defaults: AudioRoute) {
        self.init(defaults: defaults, inputs: [], outputs: [])
    }

    private static func including(_ device: AudioDevice?, in devices: [AudioDevice]) -> [AudioDevice] {
        guard let device, !devices.contains(where: { $0.id == device.id }) else { return devices }
        return [device] + devices
    }
}

public struct AudioDevicePreference: Equatable, Sendable {
    public var input: String?
    public var output: String?

    public init(input: String?, output: String?) {
        self.input = input
        self.output = output
    }

    public static let followDefaults = AudioDevicePreference(input: nil, output: nil)
}

public struct AudioDeviceChoice: Equatable, Sendable {
    public let route: AudioRoute
    public let pinned: AudioRoute

    public init(catalog: AudioDeviceCatalog, preference: AudioDevicePreference) {
        let pinnedInput = preference.input.flatMap { id in catalog.inputs.first { $0.id == id } }
        let pinnedOutput = preference.output.flatMap { id in catalog.outputs.first { $0.id == id } }
        pinned = AudioRoute(input: pinnedInput, output: pinnedOutput)
        route = AudioRoute(
            input: pinnedInput ?? catalog.defaults.input, output: pinnedOutput ?? catalog.defaults.output)
    }
}

public struct AudioDevicesView: Equatable, Sendable {
    public let route: AudioRoute
    public let catalog: AudioDeviceCatalog
    public let preference: AudioDevicePreference

    public init(route: AudioRoute, catalog: AudioDeviceCatalog, preference: AudioDevicePreference) {
        self.route = route
        self.catalog = catalog
        self.preference = preference
    }

    public var json: JSONValue {
        [
            "input": route.input?.json ?? .null,
            "output": route.output?.json ?? .null,
            "inputs": .array(catalog.inputs.map(\.json)),
            "outputs": .array(catalog.outputs.map(\.json)),
            "preferredInput": .optional(preference.input),
            "preferredOutput": .optional(preference.output),
        ]
    }
}

extension AudioDeviceChoice {
    public static let none = AudioDeviceChoice(
        catalog: AudioDeviceCatalog(defaults: AudioRoute(input: nil, output: nil)), preference: .followDefaults)
}
