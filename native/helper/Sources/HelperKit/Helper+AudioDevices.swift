import Foundation
import HelperProtocol

extension Helper {
    static let simulatedSampleRates = 8_000...192_000
    static let simulatedChannelCounts = 1...8

    func registerAudioDeviceHandlers() {
        handlers[CommandName.audioDevices] = { [unowned self] _, respond in
            respond(.success(self.routeFollower.route.json))
        }
        handlers[CommandName.testSetAudioDevices] = { [unowned self] request, respond in
            guard let simulated = self.routeWatcher as? SimulatedRouteWatcher,
                let testBackend = self.backend as? TestAudioBackend
            else {
                throw ControlFailure(code: ErrorCode.testModeOnly, message: "Only test mode simulates audio devices.")
            }
            let next = AudioRoute(
                input: try Helper.simulatedDevice(request.params["input"], param: "input"),
                output: try Helper.simulatedDevice(request.params["output"], param: "output"))
            testBackend.simulateRouteChange(
                from: simulated.current, to: next, inputFormat: try Helper.simulatedInputFormat(request))
            simulated.replace(with: next)
            respond(.success(next.json))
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
