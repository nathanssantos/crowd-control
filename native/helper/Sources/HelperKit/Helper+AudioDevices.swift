import Foundation
import HelperProtocol

extension Helper {
    static let simulatedSampleRates = 8_000...192_000
    static let simulatedChannelCounts = 1...8
    static let simulatedStartMilliseconds = 0...60_000

    static func logAudio(_ line: String) {
        FileHandle.standardError.write(Data("crowd-control-helper: \(line)\n".utf8))
    }

    func registerAudioDeviceHandlers() {
        handlers[CommandName.audioDevices] = { [unowned self] _, respond in
            respond(.success(self.routeFollower.view.json))
        }
        handlers[CommandName.audioSetPreferredDevices] = { [unowned self] request, respond in
            let preference = AudioDevicePreference(
                input: try Helper.preferredDeviceID(request, param: "input"),
                output: try Helper.preferredDeviceID(request, param: "output"))
            self.routeFollower.prefer(preference)
            respond(.success(self.routeFollower.view.json))
        }
        handlers[CommandName.testSetAudioDevices] = { [unowned self] request, respond in
            guard let simulated = self.routeWatcher as? SimulatedRouteWatcher,
                let testBackend = self.backend as? TestAudioBackend
            else {
                throw ControlFailure(code: ErrorCode.testModeOnly, message: "Only test mode simulates audio devices.")
            }
            let defaults = AudioRoute(
                input: try Helper.simulatedDevice(request.params["input"], param: "input"),
                output: try Helper.simulatedDevice(request.params["output"], param: "output"))
            let catalog = AudioDeviceCatalog(
                defaults: defaults, inputs: try Helper.simulatedDevices(request, param: "inputs"),
                outputs: try Helper.simulatedDevices(request, param: "outputs"))
            let previous = self.routeFollower.choice
            testBackend.simulateRouteChange(
                SimulatedRouteChange(
                    previous: previous,
                    next: AudioDeviceChoice(catalog: catalog, preference: self.routeFollower.preference),
                    present: catalog),
                input: SimulatedInput(
                    format: try Helper.simulatedInputFormat(request), start: try Helper.simulatedInputStart(request)))
            simulated.replace(with: catalog)
            respond(.success(defaults.json))
        }
    }

    private static func preferredDeviceID(_ request: ControlRequest, param: String) throws -> String? {
        guard let id = try request.string(param) else { return nil }
        guard !id.isEmpty else { throw ControlFailure.invalidParam(param, "must be a non-empty device id or null") }
        return id
    }

    private static func simulatedDevices(_ request: ControlRequest, param: String) throws -> [AudioDevice] {
        switch request.params[param] {
        case nil, .some(.null):
            return []
        case .some(.array(let items)):
            return try items.compactMap { try simulatedDevice($0, param: param) }
        default:
            throw ControlFailure.invalidParam(param, "must be a list of devices")
        }
    }

    private static func simulatedDevice(_ value: JSONValue?, param: String) throws -> AudioDevice? {
        switch value {
        case nil, .some(.null):
            return nil
        case .some(.object(let fields)):
            guard let id = fields["id"]?.stringValue, !id.isEmpty else {
                throw ControlFailure.invalidParam(param, "needs a non-empty id")
            }
            let transportName = fields["transport"]?.stringValue ?? AudioTransport.builtIn.rawValue
            guard let transport = AudioTransport(rawValue: transportName) else {
                throw ControlFailure.invalidParam(param, "has an unknown transport '\(transportName)'")
            }
            return AudioDevice(id: id, name: fields["name"]?.stringValue ?? id, transport: transport)
        default:
            throw ControlFailure.invalidParam(param, "must be an object or null")
        }
    }

    private static func simulatedInputStart(_ request: ControlRequest) throws -> SimulatedInputStart {
        let firstAudio = try simulatedMilliseconds(request, "inputFirstAudioAfterMs") ?? 0
        let silent = try request.bool("inputSilent") ?? false
        return SimulatedInputStart(
            firstAudioAfterNanoseconds: silent ? nil : firstAudio,
            profileSwitchAfterNanoseconds: try simulatedMilliseconds(request, "inputProfileSwitchAfterMs"))
    }

    private static func simulatedMilliseconds(_ request: ControlRequest, _ name: String) throws -> UInt64? {
        guard let milliseconds = try request.integer(name) else { return nil }
        guard simulatedStartMilliseconds.contains(milliseconds) else {
            throw ControlFailure.invalidParam(name, "must be between 0 and 60000")
        }
        return UInt64(milliseconds) * 1_000_000
    }

    private static func simulatedInputFormat(_ request: ControlRequest) throws -> SimulatedInputFormat? {
        let channels = try request.integer("inputChannels")
        guard let sampleRate = try request.integer("inputSampleRate") else {
            guard channels == nil else { throw ControlFailure.missingParam("inputSampleRate") }
            return nil
        }
        guard simulatedSampleRates.contains(sampleRate) else {
            throw ControlFailure.invalidParam("inputSampleRate", "must be between 8000 and 192000")
        }
        let channelCount = channels ?? 1
        guard simulatedChannelCounts.contains(channelCount) else {
            throw ControlFailure.invalidParam("inputChannels", "must be between 1 and 8")
        }
        return SimulatedInputFormat(sampleRate: sampleRate, channels: channelCount)
    }
}
