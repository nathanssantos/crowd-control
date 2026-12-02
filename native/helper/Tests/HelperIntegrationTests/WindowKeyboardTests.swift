import Foundation
import HelperClient
import HelperProtocol
import Testing

private func pastePage(in directory: URL) throws -> URL {
    let url = directory.appendingPathComponent("paste.html")
    let html = """
        <!doctype html><html><body style="margin:0;background:transparent">
        <div data-window-drag style="position:fixed;inset:0;border-radius:50%"></div>
        <script>
          window.pastes = 0;
          document.addEventListener('paste', () => { window.pastes += 1; });
        </script>
        </body></html>
        """
    try Data(html.utf8).write(to: url)
    return url
}

private func showPastePage(_ client: HelperClient, in folder: URL) throws {
    try client.send(CommandName.windowShow, ["url": .string(try pastePage(in: folder).absoluteString)]).unwrap()
    _ = try client.waitForEvent(EventName.windowLoaded, timeout: 10)
}

private func keyboard(_ client: HelperClient) throws -> [Bool?] {
    let inspected = try client.send(CommandName.windowInspect).unwrap()
    return [inspected["canBecomeKey"]?.boolValue, inspected["isKey"]?.boolValue]
}

private func waitUntilThePageHasTheKeyboard(_ client: HelperClient) throws {
    for _ in 0..<40 {
        let focused = try client.send(CommandName.testWindowScript, ["script": "String(document.hasFocus())"])
            .unwrap()["result"]?.stringValue
        if focused == "true" { return }
        usleep(50_000)
    }
    Issue.record("the page never got the keyboard")
}

private func pastes(_ client: HelperClient) throws -> String {
    try client.send(CommandName.testWindowScript, ["script": "window.pastes"]).unwrap()["result"]?.stringValue ?? ""
}

@Suite(.serialized) struct TheKeyboardOfTheAssistantWindow {
    @Test func hoveringOrDraggingTheCircleNeverTakesTheKeyboard() throws {
        try withWindowHelper("winkeyhover") { _, client, folder throws in
            defer { try? FileManager.default.removeItem(at: folder) }
            try showPastePage(client, in: folder)
            try client.send(CommandName.testWindowPointer, ["kind": "moved", "x": 0.5, "y": 0.5]).unwrap()
            #expect(try keyboard(client) == [false, false])
            let dragged = try client.send(CommandName.windowReplayDrag, ["x": 0.5, "y": 0.5, "dx": 40, "dy": 0])
                .unwrap()
            #expect(dragged["reachedPage"] == false)
            #expect(try keyboard(client) == [false, false])
        }
    }

    @Test func aClickOnTheCircleTakesTheKeyboardUntilItGivesItUp() throws {
        try withWindowHelper("winkeyclick") { _, client, folder throws in
            defer { try? FileManager.default.removeItem(at: folder) }
            try showPastePage(client, in: folder)
            let clicked = try client.send(CommandName.windowReplayDrag, ["x": 0.5, "y": 0.5]).unwrap()
            #expect(clicked["reachedPage"] == true)
            #expect(try keyboard(client) == [true, true])
            #expect(try client.send(CommandName.testWindowResignKey).unwrap()["key"] == false)
            #expect(try keyboard(client) == [false, false])
        }
    }

    @Test func theEditMenuAnswersCutCopyPasteAndSelectAll() throws {
        try withWindowHelper("wineditmenu") { _, client, _ throws in
            #expect(
                try client.send(CommandName.windowInspect).unwrap()["editMenu"]?.arrayValue?.compactMap(
                    \.stringValue)
                    == [
                        "Recortar ⌘X cut:", "Copiar ⌘C copy:", "Colar ⌘V paste:", "Selecionar tudo ⌘A selectAll:",
                    ])
        }
    }

    @Test func commandVOnTheClickedCircleReachesThePageAsAPaste() throws {
        try withWindowHelper("winpastecircle") { _, client, folder throws in
            defer { try? FileManager.default.removeItem(at: folder) }
            try showPastePage(client, in: folder)
            try client.send(CommandName.testWindowKey, ["key": "v"]).unwrap()
            usleep(300_000)
            #expect(try pastes(client) == "0")
            try client.send(CommandName.windowReplayDrag, ["x": 0.5, "y": 0.5]).unwrap()
            try waitUntilThePageHasTheKeyboard(client)
            try client.send(CommandName.testWindowKey, ["key": "v"]).unwrap()
            usleep(300_000)
            #expect(try pastes(client) == "1")
        }
    }

    @Test func commandVInTheLargerWindowReachesThePageAsAPaste() throws {
        try withWindowHelper("winpastewindow") { _, client, folder throws in
            defer { try? FileManager.default.removeItem(at: folder) }
            try showPastePage(client, in: folder)
            try client.send(CommandName.windowSetMode, ["mode": "window"]).unwrap()
            try client.send(CommandName.testWindowPointer, ["kind": "down", "x": 0.5, "y": 0.5]).unwrap()
            try client.send(CommandName.testWindowPointer, ["kind": "up", "x": 0.5, "y": 0.5]).unwrap()
            try waitUntilThePageHasTheKeyboard(client)
            try client.send(CommandName.testWindowKey, ["key": "v"]).unwrap()
            usleep(300_000)
            #expect(try pastes(client) == "1")
        }
    }
}
