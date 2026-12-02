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

    public init(
        _ name: String, permission: Permission? = nil, permissionForExtraDetail: Permission? = nil,
        testModeOnly: Bool = false
    ) {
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
    public static let playTone = "play.tone"
    public static let audioDevices = "audio.devices"
    public static let audioSetPreferredDevices = "audio.setPreferredDevices"
    public static let testSetAudioDevices = "test.setAudioDevices"
    public static let urlOpen = "url.open"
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
    public static let windowShow = "window.show"
    public static let windowHide = "window.hide"
    public static let windowSetFrame = "window.setFrame"
    public static let windowSetMode = "window.setMode"
    public static let windowSetInteractive = "window.setInteractive"
    public static let windowPerform = "window.perform"
    public static let windowSetMenu = "window.setMenu"
    public static let windowState = "window.state"
    public static let testMenuSelect = "test.menuSelect"
    public static let testWindowScript = "test.windowScript"
    public static let windowInspect = "window.inspect"
    public static let testWindowPointer = "test.windowPointer"
    public static let windowReplayDrag = "window.replayDrag"
    public static let windowSetGlass = "window.setGlass"
    public static let testWindowKey = "test.windowKey"
    public static let testWindowResignKey = "test.windowResignKey"
    public static let windowFollowPerson = "window.followPerson"
    public static let testWindowReopen = "test.windowReopen"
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
    public static let audioDevicesChanged = "audio.devicesChanged"
    public static let audioEngineStarted = "audio.engineStarted"
    public static let audioEngineFailed = "audio.engineFailed"
    public static let hotkeyPressed = "hotkey.pressed"
    public static let hotkeyReleased = "hotkey.released"
    public static let windowChanged = "window.changed"
    public static let windowMenuSelected = "window.menuSelected"
    public static let windowLoaded = "window.loaded"

    public static let all = [
        captureStarted, captureStopped, captureClock, playStarted, playFinished, playStopped, playRefused, levels,
        micUsersChanged, audioDevicesChanged, audioEngineStarted, audioEngineFailed, hotkeyPressed, hotkeyReleased,
        windowChanged, windowMenuSelected,
        windowLoaded,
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
        CommandDescriptor(CommandName.playTone),
        CommandDescriptor(CommandName.audioDevices),
        CommandDescriptor(CommandName.audioSetPreferredDevices),
        CommandDescriptor(CommandName.testSetAudioDevices, testModeOnly: true),
        CommandDescriptor(CommandName.urlOpen),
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
        CommandDescriptor(CommandName.windowShow),
        CommandDescriptor(CommandName.windowHide),
        CommandDescriptor(CommandName.windowSetFrame),
        CommandDescriptor(CommandName.windowSetMode),
        CommandDescriptor(CommandName.windowSetInteractive),
        CommandDescriptor(CommandName.windowPerform),
        CommandDescriptor(CommandName.windowSetMenu),
        CommandDescriptor(CommandName.windowState),
        CommandDescriptor(CommandName.testMenuSelect, testModeOnly: true),
        CommandDescriptor(CommandName.testWindowScript, testModeOnly: true),
        CommandDescriptor(CommandName.windowInspect),
        CommandDescriptor(CommandName.windowReplayDrag),
        CommandDescriptor(CommandName.windowSetGlass),
        CommandDescriptor(CommandName.testWindowPointer, testModeOnly: true),
        CommandDescriptor(CommandName.testWindowKey, testModeOnly: true),
        CommandDescriptor(CommandName.testWindowResignKey, testModeOnly: true),
        CommandDescriptor(CommandName.windowFollowPerson),
        CommandDescriptor(CommandName.testWindowReopen, testModeOnly: true),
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
            "otherAudioDucking": [
                "level": .string(otherAudioDuckingLevel.rawValue), "advanced": .bool(advancedDucking),
            ],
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
