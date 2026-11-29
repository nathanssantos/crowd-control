import Foundation

public enum ProtocolVersion {
    public static let current = 1
}

public enum ErrorCode {
    public static let invalidJSON = "request.invalidJSON"
    public static let missingCommand = "request.missingCommand"
    public static let invalidParams = "request.invalidParams"
    public static let lineTooLong = "request.lineTooLong"
    public static let unknownCommand = "command.unknown"
    public static let testModeOnly = "command.testModeOnly"
    public static let missingParam = "param.missing"
    public static let invalidParam = "param.invalid"
    public static let permissionMissing = "permission.missing"
    public static let refusedInTestMode = "permission.refusedInTestMode"
    public static let captureAlreadyRunning = "capture.alreadyRunning"
    public static let captureNoSource = "capture.noSource"
    public static let captureFailed = "capture.failed"
    public static let hotkeyUnknownKey = "hotkey.unknownKey"
    public static let hotkeyUnknownModifier = "hotkey.unknownModifier"
    public static let hotkeyNeedsModifier = "hotkey.needsModifier"
    public static let hotkeyRegistrationFailed = "hotkey.registrationFailed"
    public static let hotkeyNotSet = "hotkey.notSet"
    public static let appNotFound = "app.notFound"
    public static let appNotRunning = "app.notRunning"
    public static let appOpenFailed = "app.openFailed"
    public static let urlInvalid = "url.invalid"
    public static let urlOpenFailed = "url.openFailed"
    public static let playBusy = "play.busy"
    public static let windowNotFound = "window.notFound"
    public static let windowFocusFailed = "window.focusFailed"
    public static let notificationUnavailable = "notification.unavailable"
    public static let notificationFailed = "notification.failed"
    public static let windowMenuItemUnknown = "window.menuItemUnknown"
    public static let windowMenuItemDisabled = "window.menuItemDisabled"
    public static let windowScriptFailed = "window.scriptFailed"
    public static let internalFailure = "internal"

    public static let all = [
        invalidJSON, missingCommand, invalidParams, lineTooLong, unknownCommand, testModeOnly, missingParam,
        invalidParam,
        permissionMissing, refusedInTestMode, captureAlreadyRunning, captureNoSource, captureFailed, hotkeyUnknownKey,
        hotkeyUnknownModifier, hotkeyNeedsModifier, hotkeyRegistrationFailed, hotkeyNotSet, appNotFound, appNotRunning,
        appOpenFailed, windowNotFound, windowFocusFailed, notificationUnavailable, notificationFailed,
        windowMenuItemUnknown, windowMenuItemDisabled, windowScriptFailed, internalFailure,
    ]
}

public struct ControlFailure: Error, Equatable, Sendable {
    public let code: String
    public let message: String
    public let permission: String?

    public init(code: String, message: String, permission: String? = nil) {
        self.code = code
        self.message = message
        self.permission = permission
    }

    public static func missingParam(_ name: String) -> ControlFailure {
        ControlFailure(code: ErrorCode.missingParam, message: "Parameter '\(name)' is required.")
    }

    public static func invalidParam(_ name: String, _ reason: String) -> ControlFailure {
        ControlFailure(code: ErrorCode.invalidParam, message: "Parameter '\(name)' \(reason).")
    }

    public static func permissionMissing(_ permission: Permission) -> ControlFailure {
        ControlFailure(
            code: ErrorCode.permissionMissing,
            message: "This command needs the \(permission.rawValue) permission, which is not granted.",
            permission: permission.rawValue
        )
    }

    public var json: JSONValue {
        var fields: [String: JSONValue] = ["code": .string(code), "message": .string(message)]
        if let permission { fields["permission"] = .string(permission) }
        return .object(fields)
    }

    public init?(json: JSONValue) {
        guard let code = json["code"]?.stringValue else { return nil }
        self.init(code: code, message: json["message"]?.stringValue ?? "", permission: json["permission"]?.stringValue)
    }
}

public struct ControlRequest: Sendable {
    public let id: JSONValue
    public let command: String
    public let params: [String: JSONValue]

    public init(id: JSONValue, command: String, params: [String: JSONValue] = [:]) {
        self.id = id
        self.command = command
        self.params = params
    }

    public static func parse(line: Data) -> Result<ControlRequest, RequestParseFailure> {
        guard let value = try? JSONValue.decode(line), let fields = value.objectValue else {
            return .failure(
                RequestParseFailure(
                    id: .null,
                    failure: ControlFailure(code: ErrorCode.invalidJSON, message: "The line is not a JSON object.")))
        }
        let id = fields["id"] ?? .null
        guard let command = fields["command"]?.stringValue, !command.isEmpty else {
            return .failure(
                RequestParseFailure(
                    id: id,
                    failure: ControlFailure(
                        code: ErrorCode.missingCommand, message: "The request has no 'command' string.")))
        }
        let params: [String: JSONValue]
        switch fields["params"] {
        case nil, .some(.null): params = [:]
        case .some(.object(let object)): params = object
        default:
            return .failure(
                RequestParseFailure(
                    id: id,
                    failure: ControlFailure(code: ErrorCode.invalidParams, message: "'params' must be an object.")))
        }
        return .success(ControlRequest(id: id, command: command, params: params))
    }

    public var line: Data {
        JSONValue.object(["id": id, "command": .string(command), "params": .object(params)]).lineEncoded
    }

    public func string(_ name: String) throws -> String? {
        switch params[name] {
        case nil, .some(.null): return nil
        case .some(.string(let value)): return value
        default: throw ControlFailure.invalidParam(name, "must be a string")
        }
    }

    public func requiredString(_ name: String) throws -> String {
        guard let value = try string(name), !value.isEmpty else { throw ControlFailure.missingParam(name) }
        return value
    }

    public func bool(_ name: String) throws -> Bool? {
        switch params[name] {
        case nil, .some(.null): return nil
        case .some(.bool(let value)): return value
        default: throw ControlFailure.invalidParam(name, "must be a boolean")
        }
    }

    public func number(_ name: String) throws -> Double? {
        switch params[name] {
        case nil, .some(.null): return nil
        case .some(.number(let value)): return value
        default: throw ControlFailure.invalidParam(name, "must be a number")
        }
    }

    public func integer(_ name: String) throws -> Int? {
        guard let value = try number(name) else { return nil }
        guard value.rounded() == value, abs(value) < 9.0e15 else {
            throw ControlFailure.invalidParam(name, "must be an integer")
        }
        return Int(value)
    }

    public func strings(_ name: String) throws -> [String]? {
        switch params[name] {
        case nil, .some(.null): return nil
        case .some(.array(let values)):
            return try values.map { value in
                guard let text = value.stringValue else {
                    throw ControlFailure.invalidParam(name, "must be a list of strings")
                }
                return text
            }
        default: throw ControlFailure.invalidParam(name, "must be a list of strings")
        }
    }
}

public struct RequestParseFailure: Error, Sendable {
    public let id: JSONValue
    public let failure: ControlFailure
}

public enum ControlLine {
    public static func success(id: JSONValue, result: JSONValue) -> Data {
        JSONValue.object(["id": id, "ok": true, "result": result]).lineEncoded
    }

    public static func failure(id: JSONValue, failure: ControlFailure) -> Data {
        JSONValue.object(["id": id, "ok": false, "error": failure.json]).lineEncoded
    }

    public static func event(name: String, uptimeNanoseconds: UInt64, data: JSONValue) -> Data {
        JSONValue.object(["event": .string(name), "uptimeNs": .number(Double(uptimeNanoseconds)), "data": data])
            .lineEncoded
    }
}

public enum ControlInbound: Sendable {
    case response(id: JSONValue, result: Result<JSONValue, ControlFailure>)
    case event(name: String, uptimeNanoseconds: UInt64, data: JSONValue)

    public static func parse(line: Data) -> ControlInbound? {
        guard let value = try? JSONValue.decode(line), value.objectValue != nil else { return nil }
        if let name = value["event"]?.stringValue {
            let uptime = value["uptimeNs"]?.doubleValue.map { UInt64(max(0, $0)) } ?? 0
            return .event(name: name, uptimeNanoseconds: uptime, data: value["data"] ?? .null)
        }
        guard let ok = value["ok"]?.boolValue else { return nil }
        let id = value["id"] ?? .null
        if ok {
            return .response(id: id, result: .success(value["result"] ?? .null))
        }
        let failure =
            value["error"].flatMap(ControlFailure.init(json:))
            ?? ControlFailure(code: "response.malformed", message: "The error response has no code.")
        return .response(id: id, result: .failure(failure))
    }
}

public func uptimeNanoseconds() -> UInt64 {
    DispatchTime.now().uptimeNanoseconds
}
