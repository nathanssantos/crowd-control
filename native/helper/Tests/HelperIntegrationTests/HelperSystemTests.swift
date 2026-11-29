import Foundation
import HelperClient
import HelperProtocol
import Testing

private let packageRoot = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    .deletingLastPathComponent()
private let helperBinary = HelperProcess.locateBinary(packageRoot: packageRoot)

private func code(_ reply: ControlReply) -> String? { reply.failure?.code }

extension HelperOverTheSockets {
    @Test func micUsersListsOnlyOtherProcesses() throws {
        try withHelper("micusers") { session throws in
            let reply = try session.client.send(CommandName.micUsers).unwrap()
            let processes = try #require(reply["processes"]?.arrayValue)
            let ownPid = Int(session.process.process.processIdentifier)
            #expect(reply["excludesPid"]?.intValue == ownPid)
            #expect(processes.allSatisfy { $0["pid"]?.intValue != ownPid && $0["pid"]?.intValue != nil })
        }
    }

    @Test func theHotkeyRegistersAndItsPressAndReleaseBecomeEvents() throws {
        try withHelper("hotkey") { session throws in
            #expect(
                code(try session.client.send(CommandName.testInjectHotkey, ["phase": "pressed"]))
                    == ErrorCode.hotkeyNotSet)
            #expect(
                code(try session.client.send(CommandName.hotkeySet, ["key": "hyper"])) == ErrorCode.hotkeyUnknownKey)
            #expect(code(try session.client.send(CommandName.hotkeySet, ["key": "a"])) == ErrorCode.hotkeyNeedsModifier)
            #expect(
                code(try session.client.send(CommandName.hotkeySet, ["key": "f19", "modifiers": ["fn"]]))
                    == ErrorCode.hotkeyUnknownModifier)
            let set = try session.client.send(
                CommandName.hotkeySet, ["key": "F19", "modifiers": ["control", "option", "command", "shift"]]
            ).unwrap()
            #expect(set["registered"] == true)
            #expect(set["hotkey"]?["key"] == "f19")
            try session.client.send(CommandName.testInjectHotkey, ["phase": "pressed"]).unwrap()
            let pressed = try session.client.waitForEvent(EventName.hotkeyPressed, timeout: 2)
            #expect(pressed.data["hotkey"]?["key"] == "f19")
            try session.client.send(CommandName.testInjectHotkey, ["phase": "released"]).unwrap()
            _ = try session.client.waitForEvent(EventName.hotkeyReleased, timeout: 2)
            #expect(
                code(try session.client.send(CommandName.testInjectHotkey, ["phase": "held"])) == ErrorCode.invalidParam
            )
            #expect(try session.client.send(CommandName.hotkeyClear).unwrap()["cleared"] == true)
            #expect(
                code(try session.client.send(CommandName.testInjectHotkey, ["phase": "pressed"]))
                    == ErrorCode.hotkeyNotSet)
        }
    }

    @Test func appCommandsAnswerWithoutTakingFocusFromThePerson() throws {
        try withHelper("apps") { session throws in
            let front = try session.client.send(CommandName.appFrontmost).unwrap()["app"]
            if let pid = front?["pid"]?.intValue {
                let activated = try session.client.send(CommandName.appActivate, ["pid": .number(pid)]).unwrap()
                #expect(activated["pid"]?.intValue == pid)
            }
            #expect(code(try session.client.send(CommandName.appActivate, ["pid": 999_999])) == ErrorCode.appNotRunning)
            #expect(code(try session.client.send(CommandName.appActivate)) == ErrorCode.missingParam)
            #expect(
                code(try session.client.send(CommandName.appOpen, ["bundleId": "local.crowd-control.absent-app"]))
                    == ErrorCode.appNotFound)
            #expect(
                code(
                    try session.client.send(
                        CommandName.appOpen, ["path": "/Applications/Absent Crowd Control Fixture.app"]))
                    == ErrorCode.appNotFound)
            #expect(
                code(try session.client.send(CommandName.appOpen, ["name": "Absent Crowd Control Fixture"]))
                    == ErrorCode.appNotFound)
            #expect(code(try session.client.send(CommandName.appOpen)) == ErrorCode.missingParam)
        }
    }

    @Test func windowListGivesIdsAndFocusRefusesAWindowThatDoesNotExist() throws {
        try withHelper("windows") { session throws in
            let list = try session.client.send(CommandName.windowList).unwrap()
            let windows = try #require(list["windows"]?.arrayValue)
            #expect(windows.allSatisfy { $0["windowId"]?.intValue != nil && $0["pid"]?.intValue != nil })
            #expect(list["titlesNeed"] == "screenRecording")
            #expect(code(try session.client.send(CommandName.windowFocus, ["windowId": 0])) == ErrorCode.windowNotFound)
        }
    }

    @Test func withPermissionsDeniedTheCommandsThatNeedThemSaySo() throws {
        try withHelper("denied", files: { _ in ["--deny-all-permissions"] }) { session throws in
            let status = try session.client.send(CommandName.permissionsStatus).unwrap()
            #expect(status["simulated"] == true)
            for key in ["microphone", "accessibility", "screenRecording", "notifications"] {
                #expect(status[key] == "denied")
            }
            #expect(status["automation"]?["com.apple.systemevents"] == "denied")
            let windows = try session.client.send(CommandName.windowList).unwrap()["windows"]?.arrayValue ?? []
            if let first = windows.first?["windowId"]?.intValue {
                let focus = try session.client.send(CommandName.windowFocus, ["windowId": .number(first)])
                #expect(code(focus) == ErrorCode.permissionMissing)
                #expect(focus.failure?.permission == "accessibility")
            }
            let notification = try session.client.send(CommandName.notificationShow, ["title": "t"])
            #expect(code(notification) == ErrorCode.permissionMissing)
            #expect(notification.failure?.permission == "notifications")
        }
    }

    @Test func notificationsNeedTheAppBundle() throws {
        try withHelper("notify") { session throws in
            #expect(
                code(try session.client.send(CommandName.notificationShow, ["title": "t", "body": "b"]))
                    == ErrorCode.notificationUnavailable)
            #expect(code(try session.client.send(CommandName.notificationShow)) == ErrorCode.missingParam)
        }
    }

    @Test func permissionStatusReportsWithoutPromptingAndTestModeRefusesToRequest() throws {
        try withHelper("perms") { session throws in
            let status = try session.client.send(
                CommandName.permissionsStatus, ["automationTargets": ["com.apple.finder"]]
            ).unwrap()
            #expect(status["simulated"] == false)
            let allowed: Set<String> = ["granted", "denied", "restricted", "notDetermined", "notGranted"]
            for key in ["microphone", "accessibility", "screenRecording"] {
                #expect(allowed.contains(status[key]?.stringValue ?? ""))
            }
            #expect(status["automation"]?["com.apple.finder"]?.stringValue != nil)
            #expect(status["notifications"] == "unavailableOutsideBundle")
            let withoutNotifications = try session.client.send(
                CommandName.permissionsStatus, ["includeNotifications": false]
            ).unwrap()
            #expect(withoutNotifications["notifications"] == "notChecked")
            #expect(
                code(try session.client.send(CommandName.permissionsRequest, ["which": "microphone"]))
                    == ErrorCode.refusedInTestMode)
            #expect(
                code(try session.client.send(CommandName.permissionsRequest, ["which": "camera"]))
                    == ErrorCode.invalidParam)
        }
    }

    @Test func liveModeRefusesTheTestOnlyCommand() throws {
        try withHelper("live", testMode: false) { session throws in
            #expect(try session.client.send(CommandName.hello).unwrap()["mode"] == "live")
            #expect(
                code(try session.client.send(CommandName.testInjectHotkey, ["phase": "pressed"]))
                    == ErrorCode.testModeOnly)
        }
    }

    @Test func quitEndsTheProcessAndRemovesTheSockets() throws {
        try withHelper("quit") { session throws in
            #expect(try session.client.send(CommandName.quit).unwrap()["quitting"] == true)
            #expect(session.process.waitForExit(timeout: 3))
            #expect(session.process.process.terminationStatus == 0)
            #expect(!FileManager.default.fileExists(atPath: session.process.controlPath))
        }
    }

    @Test func theHelperStopsWhenItsOwnerExits() throws {
        let owner = Process()
        owner.executableURL = URL(fileURLWithPath: "/bin/sleep")
        owner.arguments = ["1"]
        try owner.run()
        try withHelper("owner", files: { _ in ["--owner-pid", "\(owner.processIdentifier)"] }) { session throws in
            #expect(session.process.waitForExit(timeout: 5))
            #expect(session.process.log.contains("owner"))
        }
    }

    @Test func aSecondHelperOnTheSameFolderRefusesToStart() throws {
        try withHelper("single") { session throws in
            let second = HelperProcess(
                binary: helperBinary, dataDirectory: session.directory, extraArguments: ["--test-mode"])
            try second.start()
            #expect(second.waitForExit(timeout: 3))
            #expect(second.process.terminationStatus != 0)
            #expect(try session.client.send(CommandName.hello).value != nil)
        }
    }

    @Test func anAddressOpensOnlyWhenItIsWebAndTestModeNeverOpensIt() throws {
        try withHelper("url") { session throws in
            let reply = try session.client.send(CommandName.urlOpen, ["url": "https://www.youtube.com"]).unwrap()
            #expect(reply["url"]?.stringValue == "https://www.youtube.com")
            #expect(reply["opened"]?.boolValue == false)
            #expect(
                code(try session.client.send(CommandName.urlOpen, ["url": "file:///etc/hosts"])) == ErrorCode.urlInvalid
            )
            #expect(code(try session.client.send(CommandName.urlOpen, ["url": "youtube"])) == ErrorCode.urlInvalid)
            #expect(code(try session.client.send(CommandName.urlOpen)) == ErrorCode.missingParam)
        }
    }
}
