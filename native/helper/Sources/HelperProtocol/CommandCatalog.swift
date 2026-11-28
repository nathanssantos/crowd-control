import Foundation

public enum Permission: String, CaseIterable, Sendable {
    case microphone
    case accessibility
    case automation
    case screenRecording
    case notifications
}

public struct CommandDescriptor: Equatable, Sendable {
    public let name: String
    public let permission: Permission?
    public let permissionForExtraDetail: Permission?
    public let testModeOnly: Bool

    public init(_ name: String, permission: Permission? = nil, permissionForExtraDetail: Permission? = nil, testModeOnly: Bool = false) {
        self.name = name
        self.permission = permission
        self.permissionForExtraDetail = permissionForExtraDetail
        self.testModeOnly = testModeOnly
    }

    public var json: JSONValue {
        [
            "name": .string(name),
            "permission": .optional(permission?.rawValue),
            "permissionForExtraDetail": .optional(permissionForExtraDetail?.rawValue),
            "testModeOnly": .bool(testModeOnly),
        ]
    }
}

public enum CommandName {
    public static let hello = "helper.hello"
    public static let quit = "helper.quit"
    public static let captureStart = "capture.start"
    public static let captureStop = "capture.stop"
    public static let captureStatus = "capture.status"
    public static let captureSetVoiceProcessing = "capture.setVoiceProcessing"
    public static let playStop = "play.stop"
    public static let playDuck = "play.duck"
    public static let playUnduck = "play.unduck"
    public static let playStatus = "play.status"
    public static let playSetVolume = "play.setVolume"
    public static let micUsers = "mic.users"
    public static let hotkeySet = "hotkey.set"
    public static let hotkeyClear = "hotkey.clear"
    public static let appOpen = "app.open"
    public static let appActivate = "app.activate"
    public static let appFrontmost = "app.frontmost"
    public static let windowList = "window.list"
    public static let windowFocus = "window.focus"
    public static let notificationShow = "notification.show"
    public static let permissionsStatus = "permissions.status"
    public static let permissionsRequest = "permissions.request"
    public static let testInjectHotkey = "test.injectHotkey"
    public static let testSetCaptureFile = "test.setCaptureFile"
}

public enum EventName {
    public static let captureStarted = "capture.started"
    public static let captureStopped = "capture.stopped"
    public static let playStarted = "play.started"
    public static let playFinished = "play.finished"
    public static let playStopped = "play.stopped"
    public static let playRefused = "play.refused"
    public static let captureClock = "capture.clock"
    public static let levels = "levels"
    public static let micUsersChanged = "mic.usersChanged"
    public static let hotkeyPressed = "hotkey.pressed"
    public static let hotkeyReleased = "hotkey.released"

    public static let all = [
        captureStarted, captureStopped, captureClock, playStarted, playFinished, playStopped, playRefused, levels,
        micUsersChanged, hotkeyPressed, hotkeyReleased,
    ]
}

public enum CommandCatalog {
    public static let all: [CommandDescriptor] = [
        CommandDescriptor(CommandName.hello),
        CommandDescriptor(CommandName.quit),
        CommandDescriptor(CommandName.captureStart, permission: .microphone),
        CommandDescriptor(CommandName.captureStop),
        CommandDescriptor(CommandName.captureStatus),
        CommandDescriptor(CommandName.captureSetVoiceProcessing, permission: .microphone),
        CommandDescriptor(CommandName.playStop),
        CommandDescriptor(CommandName.playDuck),
        CommandDescriptor(CommandName.playUnduck),
        CommandDescriptor(CommandName.playStatus),
        CommandDescriptor(CommandName.playSetVolume),
        CommandDescriptor(CommandName.micUsers),
        CommandDescriptor(CommandName.hotkeySet),
        CommandDescriptor(CommandName.hotkeyClear),
        CommandDescriptor(CommandName.appOpen),
        CommandDescriptor(CommandName.appActivate),
        CommandDescriptor(CommandName.appFrontmost),
        CommandDescriptor(CommandName.windowList, permissionForExtraDetail: .screenRecording),
        CommandDescriptor(CommandName.windowFocus, permission: .accessibility),
        CommandDescriptor(CommandName.notificationShow, permission: .notifications),
        CommandDescriptor(CommandName.permissionsStatus),
        CommandDescriptor(CommandName.permissionsRequest),
        CommandDescriptor(CommandName.testInjectHotkey, testModeOnly: true),
        CommandDescriptor(CommandName.testSetCaptureFile, testModeOnly: true),
    ]

    public static func descriptor(named name: String) -> CommandDescriptor? {
        all.first { $0.name == name }
    }
}

public enum DuckingLevel: String, CaseIterable, Sendable {
    case `default`
    case min
    case mid
    case max
}

public struct VoiceProcessingSettings: Equatable, Sendable {
    public var enabled: Bool
    public var otherAudioDuckingLevel: DuckingLevel
    public var advancedDucking: Bool

    public init(enabled: Bool, otherAudioDuckingLevel: DuckingLevel = .min, advancedDucking: Bool = true) {
        self.enabled = enabled
        self.otherAudioDuckingLevel = otherAudioDuckingLevel
        self.advancedDucking = advancedDucking
    }

    public static let listeningOnly = VoiceProcessingSettings(enabled: false)

    public var json: JSONValue {
        [
            "enabled": .bool(enabled),
            "otherAudioDucking": ["level": .string(otherAudioDuckingLevel.rawValue), "advanced": .bool(advancedDucking)],
        ]
    }

    public func applying(_ request: ControlRequest) throws -> VoiceProcessingSettings {
        var settings = self
        if let enabled = try request.bool("voiceProcessing") { settings.enabled = enabled }
        if let level = try request.string("otherAudioDuckingLevel") {
            guard let parsed = DuckingLevel(rawValue: level) else {
                throw ControlFailure.invalidParam("otherAudioDuckingLevel", "must be one of default, min, mid, max")
            }
            settings.otherAudioDuckingLevel = parsed
        }
        if let advanced = try request.bool("advancedDucking") { settings.advancedDucking = advanced }
        return settings
    }
}
