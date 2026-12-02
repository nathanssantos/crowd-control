import Foundation
import HelperClient
import HelperProtocol
import Testing

private func code(_ reply: ControlReply) -> String? { reply.failure?.code }

extension TheAssistantWindow {
    @Test func aWindowStateFileOutsideTheDataFolderKeepsThePlaceAcrossFreshFolders() throws {
        let place = HelperProcess.temporaryDataDirectory(label: "winplace")
        defer { try? FileManager.default.removeItem(at: place) }
        let file = place.appendingPathComponent("kept").appendingPathComponent("window.json")
        try withWindowHelper("winplace-a", extra: ["--window-state", file.path]) { _, client, folder throws in
            defer { try? FileManager.default.removeItem(at: folder) }
            try client.send(CommandName.windowSetFrame, ["x": 300, "y": 200, "width": 280]).unwrap()
            usleep(600_000)
        }
        try withWindowHelper("winplace-b", extra: ["--window-state", file.path]) { _, client, folder throws in
            defer { try? FileManager.default.removeItem(at: folder) }
            let frame = try client.send(CommandName.windowState).unwrap()["frame"]
            #expect(frame?["x"]?.doubleValue == 300)
            #expect(frame?["y"]?.doubleValue == 200)
            #expect(frame?["width"]?.doubleValue == 280)
            #expect(!FileManager.default.fileExists(atPath: folder.appendingPathComponent("window.json").path))
        }
    }

    @Test func theGlassMaterialIsChosenWhileTheWindowIsOpenAndKeptAcrossRestarts() throws {
        let folder = HelperProcess.temporaryDataDirectory(label: "winglass")
        defer { try? FileManager.default.removeItem(at: folder) }
        try withWindowHelper("winglass", directory: folder) { _, client, _ throws in
            try client.send(CommandName.windowShow, ["url": .string(try page(in: folder).absoluteString)]).unwrap()
            #expect(try client.send(CommandName.windowInspect).unwrap()["glass"]?["material"] == "hudWindow")
            let set = try client.send(
                CommandName.windowSetGlass, ["material": "popover", "emphasized": true, "alpha": 0.6, "clipped": false]
            ).unwrap()
            #expect(set["glass"]?["material"] == "popover")
            #expect(set["glass"]?["emphasized"] == true)
            #expect(set["glass"]?["state"] == "active")
            #expect(abs((set["glass"]?["alpha"]?.doubleValue ?? 0) - 0.6) < 0.001)
            #expect(set["glass"]?["clipped"] == false)
            let glass = try client.send(CommandName.windowInspect).unwrap()["glass"]
            #expect(glass?["material"] == "popover")
            #expect(glass?["masked"] == true)
            #expect(glass?["behindWindow"] == true)
            #expect(
                code(try client.send(CommandName.windowSetGlass, ["material": "windowBackground"]))
                    == ErrorCode.invalidParam)
            #expect(code(try client.send(CommandName.windowSetGlass, ["state": "sometimes"])) == ErrorCode.invalidParam)
            #expect(code(try client.send(CommandName.windowSetGlass, ["alpha": 2])) == ErrorCode.invalidParam)
            #expect(try client.send(CommandName.windowInspect).unwrap()["glass"]?["material"] == "popover")
            usleep(600_000)
        }
        try withWindowHelper("winglass", directory: folder) { _, client, _ throws in
            let glass = try client.send(CommandName.windowInspect).unwrap()["glass"]
            #expect(glass?["material"] == "popover")
            #expect(glass?["emphasized"] == true)
            #expect(glass?["clipped"] == false)
        }
    }

    @Test func theCompactWindowIsOnEveryDesktopAndOverFullScreenAppsWhileTheWindowIsNot() throws {
        try withWindowHelper("winspaces") { _, client, folder throws in
            defer { try? FileManager.default.removeItem(at: folder) }
            let spaces = try client.send(CommandName.windowInspect).unwrap()["spaces"]
            #expect(
                spaces?["widget"]?.arrayValue?.compactMap(\.stringValue)
                    == ["joinsAllSpaces", "showsOverFullScreenApps", "staysPutInMissionControl", "skipsWindowCycling"])
            #expect(
                spaces?["window"]?.arrayValue?.compactMap(\.stringValue) == [
                    "opensItsOwnFullScreen", "managedBySpaces",
                ])
        }
    }

    @Test func aStoredPositionOffEveryScreenComesBackOnAScreenWithItsSize() throws {
        let folder = HelperProcess.temporaryDataDirectory(label: "winoffscreen")
        defer { try? FileManager.default.removeItem(at: folder) }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let stored = #"{"mode":"widget","widget":[-50000,-50000,200,200],"alwaysOnTop":true}"#
        try Data(stored.utf8).write(to: folder.appendingPathComponent("window.json"))
        try withWindowHelper("winoffscreen", directory: folder) { _, client, _ throws in
            let frame = try client.send(CommandName.windowState).unwrap()["frame"]
            #expect(frame?["width"]?.doubleValue == 200)
            #expect((frame?["x"]?.doubleValue ?? -50000) > -10000)
            #expect((frame?["y"]?.doubleValue ?? -50000) > -10000)
        }
    }

    @Test func theCircleStaysSquareWithinItsLimitsAndAnOldRectangleComesBackSquare() throws {
        let folder = HelperProcess.temporaryDataDirectory(label: "winsquare")
        defer { try? FileManager.default.removeItem(at: folder) }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let old = #"{"mode":"widget","widget":[1000,40,360,140],"alwaysOnTop":true}"#
        try Data(old.utf8).write(to: folder.appendingPathComponent("window.json"))
        try withWindowHelper("winsquare", directory: folder) { _, client, _ throws in
            var frame = try client.send(CommandName.windowState).unwrap()["frame"]
            #expect(frame?["width"]?.doubleValue == 160)
            #expect(frame?["height"]?.doubleValue == 160)
            #expect(frame?["x"]?.doubleValue == 1200)
            #expect(frame?["y"]?.doubleValue == 40)
            frame = try client.send(CommandName.windowSetFrame, ["width": 900, "height": 100]).unwrap()["frame"]
            #expect(frame?["width"]?.doubleValue == 480)
            #expect(frame?["height"]?.doubleValue == 480)
            frame = try client.send(CommandName.windowSetFrame, ["height": 10]).unwrap()["frame"]
            #expect(frame?["width"]?.doubleValue == 160)
            #expect(frame?["height"]?.doubleValue == 160)
        }
    }

    @Test func theOldDefaultThatWasNeverChosenComesBackAtTheNewDefaultInTheSameCorner() throws {
        let folder = HelperProcess.temporaryDataDirectory(label: "winolddefault")
        defer { try? FileManager.default.removeItem(at: folder) }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let stored = #"{"mode":"widget","widget":[1248,24,168,168],"alwaysOnTop":true}"#
        try Data(stored.utf8).write(to: folder.appendingPathComponent("window.json"))
        try withWindowHelper("winolddefault", directory: folder) { _, client, _ throws in
            let frame = try client.send(CommandName.windowState).unwrap()["frame"]
            #expect(frame?["width"]?.doubleValue == 240)
            #expect(frame?["height"]?.doubleValue == 240)
            #expect(frame?["x"]?.doubleValue == 1176)
            #expect(frame?["y"]?.doubleValue == 24)
        }
    }

    @Test func aSizeThePersonChoseIsKeptInsideTheNewRange() throws {
        let folder = HelperProcess.temporaryDataDirectory(label: "winchosen")
        defer { try? FileManager.default.removeItem(at: folder) }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let stored = #"{"mode":"widget","widget":[1000,24,200,200],"alwaysOnTop":true}"#
        try Data(stored.utf8).write(to: folder.appendingPathComponent("window.json"))
        try withWindowHelper("winchosen", directory: folder) { _, client, _ throws in
            let frame = try client.send(CommandName.windowState).unwrap()["frame"]
            #expect(frame?["width"]?.doubleValue == 200)
            #expect(frame?["x"]?.doubleValue == 1000)
        }
    }

    @Test func largerAndSmallerStepTheCircleInItsCornerWithinTheRange() throws {
        try withWindowHelper("winsteps") { _, client, folder throws in
            defer { try? FileManager.default.removeItem(at: folder) }
            try client.send(CommandName.windowShow, ["url": .string(try page(in: folder).absoluteString)]).unwrap()
            let before = try client.send(CommandName.windowState).unwrap()["frame"]
            let right = (before?["x"]?.doubleValue ?? 0) + (before?["width"]?.doubleValue ?? 0)
            try client.send(CommandName.testMenuSelect, ["id": "window.larger"]).unwrap()
            var frame = try client.send(CommandName.windowState).unwrap()["frame"]
            #expect(frame?["width"]?.doubleValue == 280)
            #expect(frame?["height"]?.doubleValue == 280)
            #expect((frame?["x"]?.doubleValue ?? 0) + (frame?["width"]?.doubleValue ?? 0) == right)
            #expect(frame?["y"]?.doubleValue == before?["y"]?.doubleValue)
            for _ in 0..<10 { try client.send(CommandName.windowPerform, ["action": "window.larger"]).unwrap() }
            #expect(try client.send(CommandName.windowState).unwrap()["frame"]?["width"]?.doubleValue == 480)
            for _ in 0..<20 { try client.send(CommandName.windowPerform, ["action": "window.smaller"]).unwrap() }
            frame = try client.send(CommandName.windowState).unwrap()["frame"]
            #expect(frame?["width"]?.doubleValue == 160)
            #expect((frame?["x"]?.doubleValue ?? 0) + (frame?["width"]?.doubleValue ?? 0) == right)
            #expect(try client.send(CommandName.windowInspect).unwrap()["hitCornerIsNothing"] == true)
            try client.send(CommandName.windowSetMode, ["mode": "window"]).unwrap()
            let refused = try client.send(CommandName.windowPerform, ["action": "window.larger"]).unwrap()
            #expect(refused["performed"] == false)
            #expect(refused["reason"] == "notCompact")
        }
    }

    @Test func modeSizeAndPositionAreRememberedAcrossRestarts() throws {
        let folder = HelperProcess.temporaryDataDirectory(label: "winmemory")
        defer { try? FileManager.default.removeItem(at: folder) }
        try withWindowHelper("winmemory", directory: folder) { _, client, _ throws in
            try client.send(CommandName.windowSetFrame, ["width": 420, "height": 180, "x": 100, "y": 120]).unwrap()
            try client.send(CommandName.windowSetMode, ["mode": "window"]).unwrap()
            try client.send(CommandName.windowSetFrame, ["width": 800, "height": 500]).unwrap()
            #expect(try client.waitForEvent(EventName.windowChanged, timeout: 2).data["mode"] != nil)
            #expect(
                try client.send(CommandName.windowSetInteractive, ["interactive": true]).unwrap()["interactive"] == true
            )
            #expect(code(try client.send(CommandName.windowSetMode, ["mode": "tiny"])) == ErrorCode.invalidParam)
            #expect(code(try client.send(CommandName.windowSetInteractive)) == ErrorCode.missingParam)
            usleep(600_000)
        }
        try withWindowHelper("winmemory", directory: folder) { _, client, _ throws in
            var state = try client.send(CommandName.windowState).unwrap()
            #expect(state["mode"] == "window")
            #expect(state["frame"]?["width"]?.doubleValue == 800)
            try client.send(CommandName.windowSetMode, ["mode": "widget"]).unwrap()
            state = try client.send(CommandName.windowState).unwrap()
            #expect(state["frame"]?["width"]?.doubleValue == 420)
            #expect(state["frame"]?["height"]?.doubleValue == 420)
            #expect(state["frame"]?["x"]?.doubleValue == 100)
        }
    }

    @Test func aHiddenWindowStaysHiddenAndAShownOneStaysShownThroughEveryChangeOfModeOrShape() throws {
        try withWindowHelper("winkeepsvisible") { _, client, folder throws in
            defer { try? FileManager.default.removeItem(at: folder) }
            func changeEverythingButVisibility() throws {
                try client.send(CommandName.windowSetMode, ["mode": "window"]).unwrap()
                try client.send(CommandName.windowPerform, ["action": "window.compact"]).unwrap()
                try client.send(CommandName.windowPerform, ["action": "window.maximize"]).unwrap()
                try client.send(CommandName.windowPerform, ["action": "window.compact"]).unwrap()
                try client.send(CommandName.windowPerform, ["action": "window.larger"]).unwrap()
                try client.send(CommandName.windowPerform, ["action": "window.smaller"]).unwrap()
                try client.send(CommandName.windowPerform, ["action": "window.toggleAlwaysOnTop"]).unwrap()
                try client.send(CommandName.windowPerform, ["action": "window.toggleAlwaysOnTop"]).unwrap()
                try client.send(CommandName.windowSetFrame, ["x": 120, "y": 140]).unwrap()
                try client.send(CommandName.windowSetInteractive, ["interactive": false]).unwrap()
                try client.send(CommandName.windowSetInteractive, ["interactive": true]).unwrap()
            }
            func visibility() throws -> [JSONValue?] {
                let state = try client.send(CommandName.windowState).unwrap()
                return [state["visible"], state["mode"]]
            }
            try changeEverythingButVisibility()
            #expect(try visibility() == [false, "widget"])
            let url = try page(in: folder)
            try client.send(CommandName.windowShow, ["url": .string(url.absoluteString)]).unwrap()
            try changeEverythingButVisibility()
            #expect(try visibility() == [true, "widget"])
            try client.send(CommandName.windowSetMode, ["mode": "window"]).unwrap()
            #expect(try visibility() == [true, "window"])
            try client.send(CommandName.windowPerform, ["action": "window.hide"]).unwrap()
            try changeEverythingButVisibility()
            #expect(try visibility() == [false, "widget"])
        }
    }

    @Test func theDockBringsBackTheHiddenWindowWithItsPageAndNothingBeforeAPageWasShown() throws {
        try withWindowHelper("windockreopen") { _, client, folder throws in
            defer { try? FileManager.default.removeItem(at: folder) }
            func shown() throws -> [JSONValue?] {
                let state = try client.send(CommandName.windowState).unwrap()
                return [state["visible"], state["seen"], state["mode"]]
            }
            try client.send(CommandName.testWindowReopen).unwrap()
            #expect(try shown() == [false, false, "widget"])
            let url = try page(in: folder)
            try client.send(CommandName.windowShow, ["url": .string(url.absoluteString), "mode": "window"]).unwrap()
            #expect(try shown() == [true, true, "window"])
            try client.send(CommandName.windowHide).unwrap()
            #expect(try shown() == [false, false, "window"])
            let reopened = try client.send(CommandName.testWindowReopen).unwrap()
            #expect(reopened["visible"] == true)
            #expect(reopened["url"] == .string(url.absoluteString))
            #expect(try shown() == [true, true, "window"])
        }
    }

    @Test func followingThePersonKeepsTheWindowShownOrHiddenWhereTheTestCannotMoveIt() throws {
        try withWindowHelper("winfollow") { _, client, folder throws in
            defer { try? FileManager.default.removeItem(at: folder) }
            let before = try client.send(CommandName.windowState).unwrap()
            let hidden = try client.send(CommandName.windowFollowPerson).unwrap()
            #expect(hidden["visible"] == false)
            #expect(hidden["frame"] == before["frame"])
            let url = try page(in: folder)
            try client.send(CommandName.windowShow, ["url": .string(url.absoluteString)]).unwrap()
            #expect(try client.send(CommandName.windowFollowPerson).unwrap()["visible"] == true)
        }
    }

    @Test func voiceGoesOnWhileTheWindowIsShownHiddenAndChangesMode() throws {
        let folder = HelperProcess.temporaryDataDirectory(label: "winvoice")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let wav = folder.appendingPathComponent("in.wav")
        try WAVAudio(
            sampleRate: 16_000, channels: 1,
            interleavedSamples: SineTone(frequency: 300, amplitude: 0.3).samples(seconds: 2, sampleRate: 16_000)
        )
        .encodedInt16().write(to: wav)
        try withWindowHelper("winvoice", directory: folder, extra: ["--capture-file", wav.path]) {
            process, client, _ throws in
            let reader = try CaptureReader(path: process.capturePath)
            defer { reader.close() }
            usleep(50_000)
            try client.send(CommandName.captureStart).unwrap()
            let speech = SineTone(frequency: 440, amplitude: 0.5).samples(seconds: 1.5, sampleRate: 24_000)
            let writer = try PlaybackWriter.stream(
                speech, to: process.playbackPath, header: PlaybackHeader(sampleRate: 24_000, speech: "during-window"))
            defer { writer.close() }
            let url = try page(in: folder)
            try client.send(CommandName.windowShow, ["url": .string(url.absoluteString)]).unwrap()
            usleep(200_000)
            try client.send(CommandName.windowSetMode, ["mode": "window"]).unwrap()
            usleep(200_000)
            try client.send(CommandName.windowHide).unwrap()
            usleep(200_000)
            try client.send(CommandName.windowShow, ["url": .string(url.absoluteString), "mode": "widget"]).unwrap()
            let finished = try client.waitForEvent(EventName.playFinished, timeout: 5) {
                $0.data["speech"] == "during-window"
            }
            #expect(abs((finished.data["playedMs"]?.doubleValue ?? 0) - 1_500) < 2)
            _ = try client.waitForEvent(EventName.captureStopped, timeout: 5)
            reader.read(for: 0.2)
            #expect(abs(reader.data.count - 64_000) < 1_600)
        }
    }
}
