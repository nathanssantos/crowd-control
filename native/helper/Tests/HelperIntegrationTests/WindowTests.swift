import Foundation
import HelperClient
import HelperProtocol
import Testing

private let packageRoot = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    .deletingLastPathComponent()
private let helperBinary = HelperProcess.locateBinary(packageRoot: packageRoot)
private let secret = "s3cr3t-token-value"

private func page(in directory: URL) throws -> URL {
    let url = directory.appendingPathComponent("face.html")
    try Data("<!doctype html><html><body style=\"background:transparent\">face</body></html>".utf8).write(to: url)
    return url
}

private func withWindowHelper(
    _ label: String, directory: URL? = nil, extra: [String] = [],
    _ body: (HelperProcess, HelperClient, URL) throws -> Void
) throws {
    let folder = directory ?? HelperProcess.temporaryDataDirectory(label: label)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let process = HelperProcess(binary: helperBinary, dataDirectory: folder, extraArguments: ["--test-mode"] + extra)
    try process.start()
    defer { process.stop() }
    let client = try process.connect()
    defer { client.close() }
    try body(process, client, folder)
}

private func pointerPage(in directory: URL) throws -> URL {
    let url = directory.appendingPathComponent("pointer.html")
    let html = """
        <!doctype html><html><body style="margin:0;background:transparent">
        <div data-window-drag style="position:fixed;inset:0">
          <button id="speak" style="position:absolute;left:40%;top:40%;width:20%;height:20%">Falar</button>
        </div>
        <script>
          window.counts = { enter: 0, click: 0 };
          document.getElementById('speak').addEventListener('mouseenter', () => { window.counts.enter += 1; });
          document.getElementById('speak').addEventListener('click', () => { window.counts.click += 1; });
        </script>
        </body></html>
        """
    try Data(html.utf8).write(to: url)
    return url
}

private func dragPage(in directory: URL) throws -> URL {
    let url = directory.appendingPathComponent("drag.html")
    let html = """
        <!doctype html><html><body style="margin:0;background:transparent">
        <div data-window-drag style="position:fixed;inset:0;border-radius:50%">
          <canvas style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none"></canvas>
          <button id="talk" style="position:absolute;left:40%;top:40%;width:20%;height:20%">Falar</button>
        </div>
        <script>
          window.clicks = { talk: 0, face: 0 };
          document.getElementById('talk').addEventListener('click', (event) => { event.stopPropagation(); window.clicks.talk += 1; });
          document.addEventListener('click', () => { window.clicks.face += 1; });
        </script>
        </body></html>
        """
    try Data(html.utf8).write(to: url)
    return url
}

private func showDragPage(_ client: HelperClient, in folder: URL) throws {
    try client.send(CommandName.windowShow, ["url": .string(try dragPage(in: folder).absoluteString)]).unwrap()
    _ = try client.waitForEvent(EventName.windowLoaded, timeout: 10)
    let deadline = Date().addingTimeInterval(5)
    while Date() < deadline {
        let layout = try client.send(CommandName.windowInspect).unwrap()["pageLayout"]
        if (layout?["dragAreas"]?.doubleValue ?? 0) >= 1, (layout?["controls"]?.doubleValue ?? 0) >= 1 { return }
        usleep(50_000)
    }
    throw ClientError("the page never reported its layout")
}

private func clicks(_ client: HelperClient) throws -> String {
    try client.send(CommandName.testWindowScript, ["script": "JSON.stringify(window.clicks)"]).unwrap()["result"]?
        .stringValue ?? ""
}

private func ids(_ state: JSONValue) -> [String] {
    state["menu"]?.arrayValue?.compactMap { $0["id"]?.stringValue } ?? []
}

private func code(_ reply: ControlReply) -> String? { reply.failure?.code }

@Suite(.serialized) struct TheAssistantWindow {
    @Test func beforeShowingItIsAHiddenOffscreenWidgetWithTheFallbackMenu() throws {
        try withWindowHelper("winstate") { _, client, folder throws in
            defer { try? FileManager.default.removeItem(at: folder) }
            let state = try client.send(CommandName.windowState).unwrap()
            #expect(state["visible"] == false)
            #expect(state["mode"] == "widget")
            #expect(state["offscreen"] == true)
            #expect(state["frame"]?["width"]?.doubleValue == 240)
            #expect(state["frame"]?["height"]?.doubleValue == 240)
            #expect(ids(state) == WindowAction.allCases.map(\.rawValue))
        }
    }

    @Test func showingLoadsThePageWithTheTokenInTheFragmentAndNeverAnywhereElse() throws {
        try withWindowHelper("winshow") { process, client, folder throws in
            defer { try? FileManager.default.removeItem(at: folder) }
            let url = try page(in: folder)
            let shown = try client.send(
                CommandName.windowShow, ["url": .string(url.absoluteString), "token": .string(secret)]
            ).unwrap()
            #expect(shown["visible"] == true)
            #expect(shown["url"]?.stringValue == url.absoluteString)
            let loaded = try client.waitForEvent(EventName.windowLoaded, timeout: 10)
            #expect(loaded.data["url"]?.stringValue == url.absoluteString)
            let hash = try client.send(CommandName.testWindowScript, ["script": "location.hash"]).unwrap()
            #expect(hash["result"]?.stringValue == "#token=\(secret)")
            let all = try client.send(CommandName.windowList, ["layers": "all"]).unwrap()["windows"]?.arrayValue ?? []
            #expect(all.allSatisfy { $0["layer"]?.intValue != nil })
            #expect(code(try client.send(CommandName.windowList, ["layers": "some"])) == ErrorCode.invalidParam)
            let everything = String(
                decoding: try client.send(CommandName.windowState).unwrap().lineEncoded, as: UTF8.self)
            #expect(!everything.contains(secret))
            #expect(!process.log.contains(secret))
            #expect(
                client.events(named: EventName.windowChanged).allSatisfy {
                    !String(decoding: $0.data.lineEncoded, as: UTF8.self).contains(secret)
                })
            #expect(try client.send(CommandName.windowHide).unwrap()["visible"] == false)
            #expect(code(try client.send(CommandName.windowShow, ["url": "not a url"])) == ErrorCode.invalidParam)
        }
    }

    @Test func aNewMenuReplacesThePreviousOneAndItsItemsComeBackAsEvents() throws {
        try withWindowHelper("winmenu") { _, client, folder throws in
            defer { try? FileManager.default.removeItem(at: folder) }
            let first: JSONValue = [["id": "a", "label": "Primeiro"], ["id": "b", "label": "Segundo"]]
            #expect(ids(try client.send(CommandName.windowSetMenu, ["items": first]).unwrap()) == ["a", "b"])
            let second: JSONValue = [
                ["id": "ask.later", "label": "Perguntar depois"],
                ["separator": true],
                ["id": "off", "label": "Desligado", "enabled": false],
                ["label": "Mais", "items": [["id": "deep", "label": "Fundo", "checked": true]]],
            ]
            let state = try client.send(CommandName.windowSetMenu, ["items": second]).unwrap()
            #expect(ids(state) == ["ask.later", "off"])
            #expect(state["menu"]?.arrayValue?.count == 4)
            try client.send(CommandName.testMenuSelect, ["id": "ask.later"]).unwrap()
            #expect(try client.waitForEvent(EventName.windowMenuSelected, timeout: 2).data["id"] == "ask.later")
            try client.send(CommandName.testMenuSelect, ["id": "deep"]).unwrap()
            #expect(try client.waitForEvent(EventName.windowMenuSelected, timeout: 2).data["id"] == "deep")
            #expect(
                code(try client.send(CommandName.testMenuSelect, ["id": "off"])) == ErrorCode.windowMenuItemDisabled)
            #expect(code(try client.send(CommandName.testMenuSelect, ["id": "a"])) == ErrorCode.windowMenuItemUnknown)
            usleep(200_000)
            #expect(client.events(named: EventName.windowMenuSelected).isEmpty)
        }
    }

    @Test func aMenuThatIsNotAOneLevelListIsRefused() throws {
        try withWindowHelper("winbadmenu") { _, client, folder throws in
            defer { try? FileManager.default.removeItem(at: folder) }
            let nested: JSONValue = [["label": "A", "items": [["label": "B", "items": [["id": "c", "label": "C"]]]]]]
            #expect(code(try client.send(CommandName.windowSetMenu, ["items": nested])) == ErrorCode.invalidParam)
            #expect(
                code(try client.send(CommandName.windowSetMenu, ["items": [["label": "sem id"]]]))
                    == ErrorCode.invalidParam)
            #expect(
                code(try client.send(CommandName.windowSetMenu, ["items": [["id": "x", "label": ""]]]))
                    == ErrorCode.invalidParam)
            #expect(code(try client.send(CommandName.windowSetMenu, ["items": "nope"])) == ErrorCode.invalidParam)
            #expect(ids(try client.send(CommandName.windowState).unwrap()) == WindowAction.allCases.map(\.rawValue))
        }
    }

    @Test func theBuiltInEntriesWorkWithoutTheService() throws {
        try withWindowHelper("winactions") { _, client, folder throws in
            defer { try? FileManager.default.removeItem(at: folder) }
            try client.send(CommandName.windowShow, ["url": .string(try page(in: folder).absoluteString)]).unwrap()
            try client.send(CommandName.testMenuSelect, ["id": "window.maximize"]).unwrap()
            var state = try client.send(CommandName.windowState).unwrap()
            #expect(state["mode"] == "window")
            #expect((state["frame"]?["width"]?.doubleValue ?? 0) > 240)
            try client.send(CommandName.testMenuSelect, ["id": "window.compact"]).unwrap()
            state = try client.send(CommandName.windowState).unwrap()
            #expect(state["mode"] == "widget")
            #expect(state["frame"]?["width"]?.doubleValue == 240)
            let onTop = state["alwaysOnTop"]?.boolValue
            try client.send(CommandName.testMenuSelect, ["id": "window.toggleAlwaysOnTop"]).unwrap()
            #expect(try client.send(CommandName.windowState).unwrap()["alwaysOnTop"]?.boolValue == onTop.map { !$0 })
            let fullScreen = try client.send(CommandName.windowPerform, ["action": "window.fullScreen"]).unwrap()
            #expect(fullScreen["performed"] == false)
            #expect(fullScreen["reason"] == "offscreenTestMode")
            try client.send(CommandName.testMenuSelect, ["id": "window.hide"]).unwrap()
            #expect(try client.send(CommandName.windowState).unwrap()["visible"] == false)
            #expect(
                client.events(named: EventName.windowMenuSelected).map { $0.data["id"]?.stringValue ?? "" } == [
                    "window.maximize", "window.compact", "window.toggleAlwaysOnTop", "window.hide",
                ])
            #expect(
                code(try client.send(CommandName.windowPerform, ["action": "window.dance"])) == ErrorCode.invalidParam)
        }
    }

    @Test func theCompactWindowIsAGlassCircleThatTakesTheMouseAndOpensOurMenu() throws {
        try withWindowHelper("winshape") { _, client, folder throws in
            defer { try? FileManager.default.removeItem(at: folder) }
            try client.send(CommandName.windowShow, ["url": .string(try page(in: folder).absoluteString)]).unwrap()
            _ = try client.waitForEvent(EventName.windowLoaded, timeout: 10)
            let inspected = try client.send(CommandName.windowInspect).unwrap()
            #expect(inspected["mode"] == "widget")
            #expect(inspected["hitCenterIsPage"] == true)
            #expect(inspected["hitCornerIsNothing"] == true)
            #expect(inspected["canBecomeKey"] == false)
            #expect(inspected["acceptsFirstMouse"] == true)
            #expect(inspected["acceptsMouseMovedEvents"] == true)
            #expect(inspected["tracksHoverWhenInactive"] == true)
            #expect(inspected["glass"]?["present"] == true)
            #expect(inspected["glass"]?["behindWindow"] == true)
            #expect(inspected["glass"]?["material"] == "hudWindow")
            #expect(inspected["glass"]?["masked"] == true)
            #expect(inspected["glass"]?["belowPage"] == true)
            #expect(inspected["square"] == true)
            #expect(inspected["diameter"]?.doubleValue == 240)
            #expect(inspected["hasShadow"] == true)
            #expect(
                inspected["menuForRightClick"]?.arrayValue?.compactMap(\.stringValue)
                    == WindowMenuItem.fallback.map { $0.separator ? "-" : $0.label })
            let planned: JSONValue = [
                ["id": "window.maximize", "label": "Maximizar"], ["separator": true],
                ["id": "window.hide", "label": "Esconder"],
            ]
            try client.send(CommandName.windowSetMenu, ["items": planned]).unwrap()
            #expect(
                try client.send(CommandName.windowInspect).unwrap()["menuForRightClick"]?.arrayValue?.compactMap(
                    \.stringValue) == ["Maximizar", "-", "Esconder"])
        }
    }

    @Test func thePageGetsHoverAndTheFirstClick() throws {
        try withWindowHelper("winpointer") { _, client, folder throws in
            defer { try? FileManager.default.removeItem(at: folder) }
            try client.send(CommandName.windowShow, ["url": .string(try pointerPage(in: folder).absoluteString)])
                .unwrap()
            _ = try client.waitForEvent(EventName.windowLoaded, timeout: 10)
            func counts() throws -> String {
                try client.send(CommandName.testWindowScript, ["script": "JSON.stringify(window.counts)"]).unwrap()[
                    "result"]?.stringValue ?? ""
            }
            try client.send(CommandName.testWindowPointer, ["kind": "moved", "x": 0.1, "y": 0.1]).unwrap()
            try client.send(CommandName.testWindowPointer, ["kind": "moved", "x": 0.5, "y": 0.5]).unwrap()
            usleep(300_000)
            #expect(try counts() == "{\"enter\":1,\"click\":0}")
            try client.send(CommandName.testWindowPointer, ["kind": "down", "x": 0.5, "y": 0.5]).unwrap()
            try client.send(CommandName.testWindowPointer, ["kind": "up", "x": 0.5, "y": 0.5]).unwrap()
            usleep(300_000)
            #expect(
                try client.send(CommandName.testWindowScript, ["script": "window.counts.click"]).unwrap()["result"]?
                    .stringValue == "1")
            #expect(try client.send(CommandName.windowInspect).unwrap()["dragRequests"]?.doubleValue == 0)
            #expect(code(try client.send(CommandName.testWindowPointer, ["kind": "wiggle"])) == ErrorCode.invalidParam)
            #expect(
                code(try client.send(CommandName.testWindowPointer, ["kind": "moved", "x": 2]))
                    == ErrorCode.invalidParam)
        }
    }

    @Test func draggingTheFaceMovesTheWindowByTheDraggedDistanceAndKeepsItAcrossRestarts() throws {
        let folder = HelperProcess.temporaryDataDirectory(label: "windrag")
        defer { try? FileManager.default.removeItem(at: folder) }
        var moved: JSONValue = .null
        try withWindowHelper("windrag", directory: folder) { _, client, _ throws in
            try showDragPage(client, in: folder)
            let reply = try client.send(CommandName.windowReplayDrag, ["x": 0.5, "y": 0.85, "dx": 120, "dy": -80])
                .unwrap()
            #expect((reply["after"]?["x"]?.doubleValue ?? 0) - (reply["before"]?["x"]?.doubleValue ?? 0) == 120)
            #expect((reply["after"]?["y"]?.doubleValue ?? 0) - (reply["before"]?["y"]?.doubleValue ?? 0) == -80)
            #expect(reply["reachedPage"] == false)
            moved = try client.send(CommandName.windowState).unwrap()["frame"] ?? .null
            #expect(moved["x"]?.doubleValue == reply["after"]?["x"]?.doubleValue)
            usleep(150_000)
            #expect(try clicks(client) == "{\"talk\":0,\"face\":0}")
            usleep(600_000)
        }
        try withWindowHelper("windrag", directory: folder) { _, client, _ throws in
            let frame = try client.send(CommandName.windowState).unwrap()["frame"]
            #expect(frame?["x"]?.doubleValue == moved["x"]?.doubleValue)
            #expect(frame?["y"]?.doubleValue == moved["y"]?.doubleValue)
        }
    }

    @Test func aPressOnAControlNeverMovesTheWindowAndThePageGetsTheClick() throws {
        try withWindowHelper("windragcontrol") { _, client, folder throws in
            defer { try? FileManager.default.removeItem(at: folder) }
            try showDragPage(client, in: folder)
            let reply = try client.send(CommandName.windowReplayDrag, ["x": 0.5, "y": 0.5]).unwrap()
            #expect(reply["after"] == reply["before"])
            #expect(reply["reachedPage"] == true)
            usleep(300_000)
            #expect(try clicks(client) == "{\"talk\":1,\"face\":0}")
        }
    }

    @Test func aPressAndReleaseOnTheFaceWithoutMovingIsAClickOnThePage() throws {
        try withWindowHelper("windragtap") { _, client, folder throws in
            defer { try? FileManager.default.removeItem(at: folder) }
            try showDragPage(client, in: folder)
            let reply = try client.send(CommandName.windowReplayDrag, ["x": 0.5, "y": 0.85]).unwrap()
            #expect(reply["after"] == reply["before"])
            #expect(reply["reachedPage"] == true)
            usleep(300_000)
            #expect(try clicks(client) == "{\"talk\":0,\"face\":1}")
        }
    }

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

    @Test func voiceGoesOnWhileTheWindowIsShownHiddenAndChangesMode() throws {
        let folder = HelperProcess.temporaryDataDirectory(label: "winvoice")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let wav = folder.appendingPathComponent("in.wav")
        try WAVAudio(
            sampleRate: 16_000, channels: 1,
            interleavedSamples: Signal.tone(frequency: 300, amplitude: 0.3, seconds: 2, sampleRate: 16_000)
        )
        .encodedInt16().write(to: wav)
        try withWindowHelper("winvoice", directory: folder, extra: ["--capture-file", wav.path]) {
            process, client, _ throws in
            let reader = try CaptureReader(path: process.capturePath)
            defer { reader.close() }
            usleep(50_000)
            try client.send(CommandName.captureStart).unwrap()
            let speech = Signal.tone(frequency: 440, amplitude: 0.5, seconds: 1.5, sampleRate: 24_000)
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
