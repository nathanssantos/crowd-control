import Foundation
import HelperClient
import HelperProtocol
import Testing

private let packageRoot = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    .deletingLastPathComponent()
private let helperBinary = HelperProcess.locateBinary(packageRoot: packageRoot)

private let commandsCoveredHere: Set<String> = [
    CommandName.hello, CommandName.quit,
    CommandName.captureStart, CommandName.captureStop, CommandName.captureStatus, CommandName.captureSetVoiceProcessing,
    CommandName.playStop, CommandName.playDuck, CommandName.playUnduck, CommandName.playStatus,
    CommandName.playSetVolume,
    CommandName.playTone, CommandName.urlOpen,
    CommandName.testSetCaptureFile,
    CommandName.windowShow, CommandName.windowHide, CommandName.windowSetFrame, CommandName.windowSetMode,
    CommandName.windowSetInteractive, CommandName.windowPerform, CommandName.windowSetMenu, CommandName.windowState,
    CommandName.windowReplayDrag, CommandName.windowSetGlass,
    CommandName.testMenuSelect, CommandName.testWindowScript, CommandName.windowInspect, CommandName.testWindowPointer,
    CommandName.micUsers, CommandName.hotkeySet, CommandName.hotkeyClear, CommandName.testInjectHotkey,
    CommandName.appOpen, CommandName.appActivate, CommandName.appFrontmost,
    CommandName.windowList, CommandName.windowFocus, CommandName.notificationShow,
    CommandName.permissionsStatus, CommandName.permissionsRequest,
]

private struct Session {
    let process: HelperProcess
    let client: HelperClient

    var directory: URL { process.dataDirectory }
}

private func withHelper(
    _ label: String,
    testMode: Bool = true,
    files: (URL) throws -> [String] = { _ in [] },
    _ body: (Session) throws -> Void
) throws {
    let directory = HelperProcess.temporaryDataDirectory(label: label)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let arguments = (testMode ? ["--test-mode"] : []) + (try files(directory))
    let process = HelperProcess(binary: helperBinary, dataDirectory: directory, extraArguments: arguments)
    try process.start()
    defer {
        process.stop()
        process.removeDataDirectory()
    }
    let client = try process.connect()
    defer { client.close() }
    try body(Session(process: process, client: client))
}

private func writeWAV(
    _ samples: [Float], sampleRate: Int, channels: Int, into directory: URL, name: String = "input.wav"
) throws -> String {
    let url = directory.appendingPathComponent(name)
    try WAVAudio(sampleRate: sampleRate, channels: channels, interleavedSamples: samples).encodedInt16().write(to: url)
    return url.path
}

private func code(_ reply: ControlReply) -> String? { reply.failure?.code }

private let offlineRenderQuantumNanoseconds = 10_000_000.0
private let offlineRenderTickNanoseconds = 5_000_000.0
private let schedulingMarginNanoseconds = 5_000_000.0
private let offlineRenderLagNanoseconds =
    offlineRenderQuantumNanoseconds + offlineRenderTickNanoseconds + schedulingMarginNanoseconds

private func meanOutputLevel(_ client: HelperClient, seconds: Double) -> Double {
    client.discardEvents()
    usleep(useconds_t(seconds * 1_000_000))
    let values = client.events(named: EventName.levels).compactMap { $0.data["output"]?.doubleValue }
    return values.isEmpty ? 0 : values.reduce(0, +) / Double(values.count)
}

@Suite(.serialized) struct HelperOverTheSockets {
    @Test func everyCatalogCommandIsExercisedBySomeTestHere() {
        #expect(Set(CommandCatalog.all.map(\.name)) == commandsCoveredHere)
    }

    @Test func helloNamesTheAppAndListsEveryCommandWithItsPermission() throws {
        try withHelper("hello") { session throws in
            let hello = try session.client.send(CommandName.hello).unwrap()
            #expect(hello["name"] == "Crowd Control")
            #expect(hello["protocolVersion"]?.intValue == ProtocolVersion.current)
            #expect(hello["mode"] == "test")
            #expect(hello["pid"]?.intValue == Int(session.process.process.processIdentifier))
            let names = hello["commands"]?.arrayValue?.compactMap { $0["name"]?.stringValue } ?? []
            #expect(names == CommandCatalog.all.map(\.name))
            #expect(hello["playbackSampleRates"] == [16_000, 24_000])
            for socket in ["control", "capture", "playback"] {
                let path = try #require(hello["sockets"]?[socket]?.stringValue)
                let mode = try FileManager.default.attributesOfItem(atPath: path)[.posixPermissions] as? Int
                #expect(mode == 0o600)
            }
        }
    }

    @Test func badLinesAndUnknownCommandsStillGetAnAnswer() throws {
        try withHelper("badlines") { session throws in
            try session.client.sendRawLine("not json")
            let invalid = try session.client.waitForReply(id: .null, timeout: 3)
            #expect(code(invalid) == ErrorCode.invalidJSON)
            #expect(code(try session.client.send("does.not.exist")) == ErrorCode.unknownCommand)
            #expect(code(try session.client.send(CommandName.windowFocus)) == ErrorCode.missingParam)
            #expect(code(try session.client.send(CommandName.playDuck, ["level": "half"])) == ErrorCode.invalidParam)
        }
    }

    @Test func aWAVFedAsTheMicrophoneArrivesAsSixteenKilohertzMonoWithLevels() throws {
        let tone = Signal.tone(frequency: 440, amplitude: 0.5, seconds: 1, sampleRate: 48_000, channels: 2)
        try withHelper(
            "capture", files: { ["--capture-file", try writeWAV(tone, sampleRate: 48_000, channels: 2, into: $0)] }
        ) { session throws in
            let reader = try CaptureReader(path: session.process.capturePath)
            defer { reader.close() }
            usleep(50_000)
            let started = try session.client.send(CommandName.captureStart).unwrap()
            #expect(started["source"] == "file")
            #expect(started["format"]?["sampleRate"]?.intValue == 16_000)
            _ = try session.client.waitForEvent(EventName.captureStarted, timeout: 2)
            usleep(300_000)
            let status = try session.client.send(CommandName.captureStatus).unwrap()
            #expect(status["capturing"] == true)
            #expect(status["captureClients"]?.intValue == 1)
            #expect(status["heldByThisProcess"] == false)
            reader.read(for: 3) { $0.count >= 31_000 }
            let stopped = try session.client.waitForEvent(EventName.captureStopped, timeout: 3)
            #expect(stopped.data["reason"] == "sourceEnded")
            reader.read(for: 0.2)
            #expect(abs(reader.data.count - 32_000) < 1_600)
            let level = PCM.rootMeanSquare(PCM.floats(fromInt16LittleEndian: reader.data))
            #expect(abs(level - 0.5 / 2.0.squareRoot()) < 0.05)
            let inputLevels = session.client.events(named: EventName.levels).compactMap {
                $0.data["input"]?.doubleValue
            }
            #expect(inputLevels.count >= 20 && inputLevels.count <= 45)
            #expect(inputLevels.contains { $0 > 0.2 })
            #expect(try session.client.send(CommandName.captureStatus).unwrap()["capturing"] == false)
        }
    }

    @Test func captureStopReleasesTheSourceAndASecondStartIsRefused() throws {
        let long = Signal.tone(frequency: 300, amplitude: 0.3, seconds: 5, sampleRate: 16_000)
        try withHelper(
            "capstop", files: { ["--capture-file", try writeWAV(long, sampleRate: 16_000, channels: 1, into: $0)] }
        ) { session throws in
            try session.client.send(CommandName.captureStart).unwrap()
            #expect(code(try session.client.send(CommandName.captureStart)) == ErrorCode.captureAlreadyRunning)
            let stop = try session.client.send(CommandName.captureStop).unwrap()
            #expect(stop["wasCapturing"] == true)
            #expect(stop["released"] == true)
            #expect(stop["heldByThisProcess"] == false)
            #expect(try session.client.waitForEvent(EventName.captureStopped, timeout: 2).data["reason"] == "command")
            #expect(try session.client.send(CommandName.captureStatus).unwrap()["capturing"] == false)
            #expect(try session.client.send(CommandName.captureStop).unwrap()["wasCapturing"] == false)
        }
    }

    @Test func testModeWithoutACaptureFileSaysThereIsNoSource() throws {
        try withHelper("nosource") { session throws in
            #expect(code(try session.client.send(CommandName.captureStart)) == ErrorCode.captureNoSource)
        }
    }

    @Test func voiceProcessingIsASwitchThatTheNextCaptureCarries() throws {
        try withHelper("voiceproc") { session throws in
            let reply = try session.client.send(
                CommandName.captureSetVoiceProcessing, ["voiceProcessing": true, "otherAudioDuckingLevel": "mid"]
            ).unwrap()
            #expect(reply["voiceProcessing"]?["enabled"] == true)
            #expect(reply["voiceProcessing"]?["otherAudioDucking"]?["level"] == "mid")
            #expect(reply["appliedToRunningCapture"] == false)
            #expect(
                code(try session.client.send(CommandName.captureSetVoiceProcessing, ["otherAudioDuckingLevel": "loud"]))
                    == ErrorCode.invalidParam)
            let status = try session.client.send(CommandName.captureStatus).unwrap()
            #expect(status["voiceProcessing"]?["enabled"] == true)
        }
    }

    @Test func aPlaybackStreamIsRenderedAndReportsStartAndFinish() throws {
        try withHelper("playback", files: { ["--playback-sink", $0.appendingPathComponent("out.wav").path] }) {
            session throws in
            let tone = Signal.tone(frequency: 440, amplitude: 0.5, seconds: 0.5, sampleRate: 16_000)
            let writer = try PlaybackWriter.stream(tone, to: session.process.playbackPath)
            defer { writer.close() }
            _ = try session.client.waitForEvent(EventName.playStarted, timeout: 3)
            #expect(try session.client.send(CommandName.playStatus).unwrap()["playing"] == true)
            _ = try session.client.waitForEvent(EventName.playFinished, timeout: 3)
            let outputLevels = session.client.events(named: EventName.levels).compactMap {
                $0.data["output"]?.doubleValue
            }
            #expect(outputLevels.contains { $0 > 0.2 })
            let rendered = try WAVAudio.parse(Data(contentsOf: session.directory.appendingPathComponent("out.wav")))
            let loudFrames = rendered.interleavedSamples.filter { abs($0) > 0.3 }.count
            #expect(loudFrames > Int(0.2 * 48_000))
            #expect(try session.client.send(CommandName.playStatus).unwrap()["playing"] == false)
        }
    }

    @Test func playStopSilencesWithinTheTargetAndClosesTheStream() throws {
        try withHelper("playstop") { session throws in
            let idle = try session.client.send(CommandName.playStop).unwrap()
            #expect(idle["wasPlaying"] == false)
            let tone = Signal.tone(frequency: 440, amplitude: 0.5, seconds: 3, sampleRate: 16_000)
            let writer = try PlaybackWriter.stream(tone, to: session.process.playbackPath, closeWhenDone: false)
            defer { writer.close() }
            _ = try session.client.waitForEvent(EventName.playStarted, timeout: 3)
            usleep(300_000)
            let stop = try session.client.send(CommandName.playStop).unwrap()
            #expect(stop["wasPlaying"] == true)
            #expect(stop["droppedStream"] == true)
            #expect(stop["method"] == "observedRenderedSilence")
            let silenced = try #require(stop["silencedAfterMs"]?.doubleValue)
            #expect(silenced < 300)
            _ = try session.client.waitForEvent(EventName.playStopped, timeout: 1)
            #expect(writer.read(timeout: 1) == nil)
            #expect(try session.client.send(CommandName.playStatus).unwrap()["playing"] == false)
            #expect(session.client.events(named: EventName.playFinished).isEmpty)
        }
    }

    @Test func duckLowersTheOutputAtOnceAndUnduckRestoresIt() throws {
        try withHelper("duck") { session throws in
            let tone = Signal.tone(frequency: 440, amplitude: 0.5, seconds: 4, sampleRate: 16_000)
            let writer = try PlaybackWriter.stream(tone, to: session.process.playbackPath, closeWhenDone: false)
            defer { writer.close() }
            _ = try session.client.waitForEvent(EventName.playStarted, timeout: 3)
            usleep(200_000)
            let full = meanOutputLevel(session.client, seconds: 0.4)
            let ducked = try session.client.send(CommandName.playDuck, ["level": 0.25]).unwrap()
            #expect(ducked["volume"]?.doubleValue == 0.25)
            #expect(ducked["ducked"] == true)
            usleep(60_000)
            let low = meanOutputLevel(session.client, seconds: 0.4)
            #expect(try session.client.send(CommandName.playUnduck).unwrap()["ducked"] == false)
            usleep(60_000)
            let restored = meanOutputLevel(session.client, seconds: 0.4)
            #expect(full > 0.3)
            #expect(abs(low / full - 0.25) < 0.05)
            #expect(abs(restored / full - 1) < 0.1)
            #expect(code(try session.client.send(CommandName.playDuck, ["level": 2])) == ErrorCode.invalidParam)
            try session.client.send(CommandName.playStop).unwrap()
        }
    }

    @Test func aSecondPlaybackConnectionIsClosedWhileTheFirstIsOpen() throws {
        try withHelper("busy") { session throws in
            let tone = Signal.tone(frequency: 440, amplitude: 0.5, seconds: 2, sampleRate: 16_000)
            let first = try PlaybackWriter.stream(tone, to: session.process.playbackPath, closeWhenDone: false)
            defer { first.close() }
            _ = try session.client.waitForEvent(EventName.playStarted, timeout: 3)
            let second = try UnixStreamSocket(path: session.process.playbackPath)
            defer { second.close() }
            #expect(second.read(timeout: 1) == nil)
            #expect(try session.client.waitForEvent(EventName.playRefused, timeout: 1).data["reason"] == "busy")
            #expect(try session.client.send(CommandName.playStatus).unwrap()["streamOpen"] == true)
        }
    }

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

    @Test func aTwentyFourKilohertzStreamKeepsTheBandAboveEightKilohertz() throws {
        try withHelper("rate24", files: { ["--playback-sink", $0.appendingPathComponent("out.wav").path] }) {
            session throws in
            let high = Signal.tone(frequency: 10_000, amplitude: 0.5, seconds: 0.6, sampleRate: 24_000)
            let writer = try PlaybackWriter.stream(
                high, to: session.process.playbackPath, header: PlaybackHeader(sampleRate: 24_000, speech: "high-band"))
            defer { writer.close() }
            let started = try session.client.waitForEvent(EventName.playStarted, timeout: 3)
            #expect(started.data["speech"] == "high-band")
            #expect(started.data["sampleRate"]?.intValue == 24_000)
            let finished = try session.client.waitForEvent(EventName.playFinished, timeout: 3)
            #expect(finished.data["speech"] == "high-band")
            let rendered = try WAVAudio.parse(Data(contentsOf: session.directory.appendingPathComponent("out.wav")))
            let start = try #require(started.data["offlineSinkFrame"]?.intValue)
            let window = rendered.interleavedSamples[(start + 4_800)..<(start + 19_200)]
            #expect(abs(Goertzel.amplitude(of: 10_000, in: window, sampleRate: 48_000) - 0.5) < 0.05)
        }
    }

    @Test func aRawStreamWithoutHeaderStaysSixteenKilohertz() throws {
        try withHelper("rate16", files: { ["--playback-sink", $0.appendingPathComponent("out.wav").path] }) {
            session throws in
            let tone = Signal.tone(frequency: 6_000, amplitude: 0.5, seconds: 0.6, sampleRate: 16_000)
            let writer = try PlaybackWriter.stream(tone, to: session.process.playbackPath)
            defer { writer.close() }
            let started = try session.client.waitForEvent(EventName.playStarted, timeout: 3)
            #expect(started.data["sampleRate"]?.intValue == 16_000)
            #expect(started.data["speech"]?.stringValue?.hasPrefix("s") == true)
            let finished = try session.client.waitForEvent(EventName.playFinished, timeout: 3)
            #expect(abs((finished.data["playedMs"]?.doubleValue ?? 0) - 600) < 5)
            let rendered = try WAVAudio.parse(Data(contentsOf: session.directory.appendingPathComponent("out.wav")))
            let start = try #require(started.data["offlineSinkFrame"]?.intValue)
            let window = rendered.interleavedSamples[(start + 4_800)..<(start + 19_200)]
            #expect(abs(Goertzel.amplitude(of: 6_000, in: window, sampleRate: 48_000) - 0.5) < 0.05)
        }
    }

    @Test func anInvalidHeaderClosesTheStreamAndSaysWhy() throws {
        try withHelper("badheader") { session throws in
            let socket = try UnixStreamSocket(path: session.process.playbackPath)
            defer { socket.close() }
            try socket.write(Data("CCPCM/1 rate=44100\n".utf8))
            #expect(
                try session.client.waitForEvent(EventName.playRefused, timeout: 2).data["reason"] == "invalidHeader")
            #expect(socket.read(timeout: 1) == nil)
            #expect(session.client.events(named: EventName.playStarted).isEmpty)
        }
    }

    @Test func theSpeechTimelineSaysWhenTheVoiceReachedAndLeftTheOutput() throws {
        try withHelper("timeline", files: { ["--playback-sink", $0.appendingPathComponent("out.wav").path] }) {
            session throws in
            let tone = Signal.tone(frequency: 440, amplitude: 0.5, seconds: 0.5, sampleRate: 24_000)
            let openedAt = uptimeNanoseconds()
            let writer = try PlaybackWriter.stream(
                tone, to: session.process.playbackPath, header: PlaybackHeader(sampleRate: 24_000, speech: "t1"))
            defer { writer.close() }
            let started = try session.client.waitForEvent(EventName.playStarted, timeout: 3)
            let finished = try session.client.waitForEvent(EventName.playFinished, timeout: 3)
            let start = try #require(started.data["outputStartUptimeNs"]?.doubleValue)
            let end = try #require(finished.data["outputEndUptimeNs"]?.doubleValue)
            #expect(start >= Double(openedAt))
            #expect(start <= Double(started.receivedAtUptimeNanoseconds))
            #expect(abs((end - start) / 1e6 - 500) < 1)
            #expect(started.data["clock"] == "offlineRender")
            #expect(started.data["outputLatencyNs"]?.doubleValue == 0)
            #expect(started.data["audibleFromUptimeNs"]?.doubleValue == start)
            #expect(finished.data["audibleUntilUptimeNs"]?.doubleValue == end)
            let rendered = try WAVAudio.parse(Data(contentsOf: session.directory.appendingPathComponent("out.wav")))
            let startFrame = try #require(started.data["offlineSinkFrame"]?.intValue)
            let firstLoud = try #require(rendered.interleavedSamples.firstIndex { abs($0) > 0.01 })
            #expect(firstLoud >= startFrame)
            #expect(firstLoud - startFrame < 48)
        }
    }

    @Test func aStopEndsTheTimelineWhereTheSoundWasCut() throws {
        try withHelper("stoptimeline") { session throws in
            let tone = Signal.tone(frequency: 440, amplitude: 0.5, seconds: 3, sampleRate: 16_000)
            let writer = try PlaybackWriter.stream(
                tone, to: session.process.playbackPath, header: PlaybackHeader(speech: "cut"), closeWhenDone: false)
            defer { writer.close() }
            let started = try session.client.waitForEvent(EventName.playStarted, timeout: 3)
            usleep(300_000)
            let sentAt = uptimeNanoseconds()
            let stop = try session.client.send(CommandName.playStop).unwrap()
            #expect(stop["speech"] == "cut")
            let end = try #require(stop["outputEndUptimeNs"]?.doubleValue)
            let start = try #require(started.data["outputStartUptimeNs"]?.doubleValue)
            #expect(end >= Double(sentAt) - offlineRenderLagNanoseconds)
            #expect(end <= Double(uptimeNanoseconds()))
            #expect(abs((stop["playedMs"]?.doubleValue ?? 0) - (end - start) / 1e6) < 1)
        }
    }

    @Test func theCaptureClockMapsEverySixteenKilohertzFrameToTheHelperClock() throws {
        let long = Signal.tone(frequency: 300, amplitude: 0.3, seconds: 2.5, sampleRate: 48_000)
        try withHelper(
            "clock", files: { ["--capture-file", try writeWAV(long, sampleRate: 48_000, channels: 1, into: $0)] }
        ) { session throws in
            let started = try session.client.send(CommandName.captureStart).unwrap()
            let startedAt = try #require(started["startedAtUptimeNs"]?.doubleValue)
            _ = try session.client.waitForEvent(EventName.captureStopped, timeout: 5)
            let clocks = session.client.events(named: EventName.captureClock)
            #expect(clocks.count >= 3)
            let first = try #require(clocks.first)
            #expect(first.data["frame"]?.intValue == 0)
            #expect(first.data["sampleRate"]?.intValue == 16_000)
            #expect(abs((first.data["uptimeNs"]?.doubleValue ?? 0) - startedAt) < 1)
            for clock in clocks {
                let frame = Double(clock.data["frame"]?.intValue ?? -1)
                let uptime = clock.data["uptimeNs"]?.doubleValue ?? 0
                #expect(abs((uptime - startedAt) / 1e6 - frame / 16) < 1)
            }
        }
    }

    @Test func theSpeechVolumeScalesTheOutputTogetherWithTheDuck() throws {
        try withHelper("volume") { session throws in
            let tone = Signal.tone(frequency: 440, amplitude: 0.5, seconds: 4, sampleRate: 16_000)
            let writer = try PlaybackWriter.stream(tone, to: session.process.playbackPath, closeWhenDone: false)
            defer { writer.close() }
            _ = try session.client.waitForEvent(EventName.playStarted, timeout: 3)
            usleep(200_000)
            let full = meanOutputLevel(session.client, seconds: 0.3)
            let half = try session.client.send(CommandName.playSetVolume, ["volume": 0.5]).unwrap()
            #expect(half["speechVolume"]?.doubleValue == 0.5)
            #expect(half["volume"]?.doubleValue == 1)
            usleep(60_000)
            let halved = meanOutputLevel(session.client, seconds: 0.3)
            try session.client.send(CommandName.playDuck, ["level": 0.5]).unwrap()
            usleep(60_000)
            let quartered = meanOutputLevel(session.client, seconds: 0.3)
            try session.client.send(CommandName.playUnduck).unwrap()
            usleep(60_000)
            let stillHalved = meanOutputLevel(session.client, seconds: 0.3)
            #expect(abs(halved / full - 0.5) < 0.05)
            #expect(abs(quartered / full - 0.25) < 0.05)
            #expect(abs(stillHalved / full - 0.5) < 0.05)
            #expect(code(try session.client.send(CommandName.playSetVolume, ["volume": 1.5])) == ErrorCode.invalidParam)
            #expect(code(try session.client.send(CommandName.playSetVolume)) == ErrorCode.missingParam)
            try session.client.send(CommandName.playStop).unwrap()
        }
    }

    @Test func theAsleepToneIsShortSoftAndAtTheSpeechVolume() throws {
        try withHelper("tone") { session throws in
            try session.client.send(CommandName.playSetVolume, ["volume": 0.5]).unwrap()
            let played = try session.client.send(CommandName.playTone, ["tone": "asleep"]).unwrap()
            #expect(played["speech"]?.stringValue == "tone-1")
            #expect(played["durationMs"]?.doubleValue == 240)
            let started = try session.client.waitForEvent(EventName.playStarted, timeout: 3)
            #expect(started.data["speech"]?.stringValue == "tone-1")
            let level = meanOutputLevel(session.client, seconds: 0.2)
            let finished = try session.client.waitForEvent(EventName.playFinished, timeout: 3)
            #expect(abs((finished.data["playedMs"]?.doubleValue ?? 0) - 240) < 2)
            #expect(level > 0.005 && level < 0.12 * 0.5)
            #expect(code(try session.client.send(CommandName.playTone, ["tone": "loud"])) == ErrorCode.invalidParam)
            let long = Signal.tone(frequency: 440, amplitude: 0.2, seconds: 2, sampleRate: 16_000)
            let writer = try PlaybackWriter.stream(long, to: session.process.playbackPath, closeWhenDone: false)
            defer { writer.close() }
            _ = try session.client.waitForEvent(EventName.playStarted, timeout: 3) {
                $0.data["speech"]?.stringValue != "tone-1"
            }
            #expect(code(try session.client.send(CommandName.playTone)) == ErrorCode.playBusy)
            try session.client.send(CommandName.playStop).unwrap()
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

    @Test func aTestCanSwapTheCaptureFileBetweenCaptures() throws {
        let first = Signal.tone(frequency: 300, amplitude: 0.3, seconds: 0.3, sampleRate: 16_000)
        try withHelper(
            "swapfile", files: { ["--capture-file", try writeWAV(first, sampleRate: 16_000, channels: 1, into: $0)] }
        ) { session throws in
            let second = try writeWAV(
                Signal.tone(frequency: 300, amplitude: 0.3, seconds: 1.0, sampleRate: 16_000), sampleRate: 16_000,
                channels: 1, into: session.directory, name: "second.wav")
            #expect(
                try session.client.send(CommandName.testSetCaptureFile, ["path": .string(second)]).unwrap()[
                    "captureFile"]?.stringValue == second)
            let reader = try CaptureReader(path: session.process.capturePath)
            defer { reader.close() }
            usleep(50_000)
            try session.client.send(CommandName.captureStart).unwrap()
            #expect(
                code(try session.client.send(CommandName.testSetCaptureFile, ["path": .string(second)]))
                    == ErrorCode.captureAlreadyRunning)
            let third = try writeWAV(
                Signal.tone(frequency: 300, amplitude: 0.3, seconds: 0.5, sampleRate: 16_000), sampleRate: 16_000,
                channels: 1, into: session.directory, name: "third.wav")
            try session.client.send(CommandName.testSetCaptureFile, ["path": .string(third), "atNextStart": true])
                .unwrap()
            _ = try session.client.waitForEvent(EventName.captureStopped, timeout: 3)
            reader.read(for: 0.2)
            #expect(abs(reader.data.count - 32_000) < 1_600)
            try session.client.send(CommandName.captureStart).unwrap()
            _ = try session.client.waitForEvent(EventName.captureStopped, timeout: 3)
            reader.read(for: 0.2)
            #expect(abs(reader.data.count - 48_000) < 1_600)
            #expect(
                code(try session.client.send(CommandName.testSetCaptureFile, ["path": "/nonexistent.wav"]))
                    == ErrorCode.invalidParam)
        }
    }

    @Test func liveModeRefusesToSwapTheCaptureFile() throws {
        try withHelper("liveswap", testMode: false) { session throws in
            #expect(
                code(try session.client.send(CommandName.testSetCaptureFile, ["path": "/etc/hosts"]))
                    == ErrorCode.testModeOnly)
        }
    }
}

private func bandCenter(_ band: Int) -> Double {
    let edges = SpectrumBands.edges()
    return (edges[band] * edges[band + 1]).squareRoot()
}

private func bandFrames(_ client: HelperClient, _ key: String) -> [[Double]] {
    client.events(named: EventName.levels).compactMap { $0.data[key]?.arrayValue?.compactMap(\.doubleValue) }
}

private func captureBands(of samples: [Float], sampleRate: Int, label: String) throws -> [[Double]] {
    var frames: [[Double]] = []
    try withHelper(
        label, files: { ["--capture-file", try writeWAV(samples, sampleRate: sampleRate, channels: 1, into: $0)] }
    ) { session throws in
        let reader = try CaptureReader(path: session.process.capturePath)
        defer { reader.close() }
        try session.client.send(CommandName.captureStart).unwrap()
        _ = try session.client.waitForEvent(EventName.captureStopped, timeout: 5)
        usleep(100_000)
        frames = bandFrames(session.client, "inputBands")
    }
    return frames
}

private func playbackBands(of samples: [Float], sampleRate: Int, label: String) throws -> [[Double]] {
    var frames: [[Double]] = []
    try withHelper(label) { session throws in
        let writer = try PlaybackWriter.stream(
            samples, to: session.process.playbackPath, header: PlaybackHeader(sampleRate: sampleRate, speech: label))
        defer { writer.close() }
        _ = try session.client.waitForEvent(EventName.playFinished, timeout: 10)
        usleep(100_000)
        frames = bandFrames(session.client, "outputBands")
    }
    return frames
}

private let toneBand = 9
private let smallBandLeak = 0.1

@Suite struct SpectrumThroughTheHelper {
    @Test func aToneFedAsTheMicrophoneLightsItsBandAndNoOther() throws {
        let tone = Signal.tone(frequency: bandCenter(toneBand), amplitude: 0.02, seconds: 1, sampleRate: 48_000)
        let frames = try captureBands(of: tone, sampleRate: 48_000, label: "bandtone")
        #expect(frames.count >= 20)
        #expect(frames.allSatisfy { $0.count == SpectrumBands.count })
        let steady = frames.dropFirst(3).dropLast(3)
        #expect(steady.allSatisfy { $0[toneBand] > 0.6 })
        #expect(
            steady.allSatisfy { frame in
                frame.enumerated().allSatisfy { $0.offset == toneBand || $0.element <= smallBandLeak }
            })
    }

    @Test func aSilentMicrophoneGivesZeros() throws {
        let frames = try captureBands(
            of: Signal.silence(seconds: 1, sampleRate: 16_000), sampleRate: 16_000, label: "bandsilent")
        #expect(frames.count >= 20)
        #expect(frames.allSatisfy { $0 == [Double](repeating: 0, count: SpectrumBands.count) })
    }

    @Test func speechFedAsTheMicrophoneMovesManyBands() throws {
        let frames = try captureBands(
            of: Signal.speechLike(amplitude: 0.1, seconds: 2, sampleRate: 16_000), sampleRate: 16_000,
            label: "bandspeech")
        #expect((frames.map { $0.filter { $0 > 0.2 }.count }.max() ?? 0) >= 12)
        let moving = (0..<SpectrumBands.count).filter { band in
            let values = frames.map { $0[band] }
            return (values.max() ?? 0) - (values.min() ?? 0) > 0.3
        }
        #expect(moving.count >= 12)
    }

    @Test func theAssistantsOwnSpeechMovesTheOutputBands() throws {
        let frames = try playbackBands(
            of: Signal.speechLike(amplitude: 0.3, seconds: 2, sampleRate: 24_000), sampleRate: 24_000,
            label: "bandplayed")
        #expect(frames.count >= 30)
        let moving = (0..<SpectrumBands.count).filter { band in
            let values = frames.map { $0[band] }
            return (values.max() ?? 0) - (values.min() ?? 0) > 0.3
        }
        #expect(moving.count >= 12)
    }

    @Test func aSteadyPlayedSoundGivesNoZeroLevelWhileItSounds() throws {
        try withHelper("steadylevel") { session throws in
            let tone = Signal.tone(frequency: 440, amplitude: 0.5, seconds: 1, sampleRate: 24_000)
            let writer = try PlaybackWriter.stream(
                tone, to: session.process.playbackPath, header: PlaybackHeader(sampleRate: 24_000, speech: "steady"))
            defer { writer.close() }
            _ = try session.client.waitForEvent(EventName.playFinished, timeout: 10)
            usleep(100_000)
            let levels = session.client.events(named: EventName.levels).compactMap { $0.data["output"]?.doubleValue }
            #expect(levels.filter { $0 > 0.2 }.count >= 25)
            let first = levels.firstIndex { $0 > 0 } ?? 0
            let last = levels.lastIndex { $0 > 0 } ?? 0
            #expect(!levels[first...last].contains(0), "\(levels)")
        }
    }

    @Test func aPlayedToneLightsItsOutputBandAndNoOther() throws {
        let frames = try playbackBands(
            of: Signal.tone(frequency: bandCenter(toneBand), amplitude: 0.02, seconds: 1, sampleRate: 24_000),
            sampleRate: 24_000, label: "bandplaytone")
        let lit = frames.filter { $0[toneBand] > 0.6 }
        #expect(lit.count >= 20)
        let steady = lit.dropFirst(3).dropLast(3)
        #expect(
            steady.allSatisfy { frame in
                frame.enumerated().allSatisfy { $0.offset == toneBand || $0.element <= smallBandLeak }
            }, "\(lit)")
    }
}
