import Foundation
import HelperClient
import HelperProtocol
import Testing

private let packageRoot = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    .deletingLastPathComponent()

private struct Fixture {
    let root: JSONValue

    init() throws {
        root = try JSONValue.decode(Data(contentsOf: packageRoot.appendingPathComponent("protocol/messages.json")))
    }

    func command(_ name: String) -> JSONValue? { root["commands"]?[name] }

    func event(_ name: String) -> JSONValue? { root["events"]?[name] }

    var commandsRealInTestMode: Set<String> { names(in: "commands") }

    var eventsRealInTestMode: Set<String> { names(in: "events") }

    private func names(in section: String) -> Set<String> {
        Set((root[section]?.objectValue ?? [:]).filter { $0.value["realInTestMode"] == true }.keys)
    }
}

private func kind(_ value: JSONValue) -> String {
    switch value {
    case .null: return "null"
    case .bool: return "boolean"
    case .number: return "number"
    case .string: return "string"
    case .array: return "array"
    case .object: return "object"
    }
}

private func shapeMismatches(_ actual: JSONValue, _ expected: JSONValue, optional: Set<String> = [], path: String)
    -> [String]
{
    switch (actual, expected) {
    case (.null, _), (_, .null):
        return []
    case (.object(let actualFields), .object(let expectedFields)):
        var problems: [String] = []
        for key in actualFields.keys.sorted() where expectedFields[key] == nil {
            problems.append("\(path).\(key) is sent but not in the fixture")
        }
        for key in expectedFields.keys.sorted() where actualFields[key] == nil && !optional.contains(key) {
            problems.append("\(path).\(key) is in the fixture but not sent")
        }
        for (key, value) in actualFields {
            if let expectedValue = expectedFields[key] {
                problems += shapeMismatches(value, expectedValue, path: "\(path).\(key)")
            }
        }
        return problems
    case (.array(let actualItems), .array(let expectedItems)):
        guard let first = actualItems.first, let expectedFirst = expectedItems.first else { return [] }
        return shapeMismatches(first, expectedFirst, path: "\(path)[0]")
    case (.bool, .bool), (.number, .number), (.string, .string):
        return []
    default:
        return ["\(path) is \(kind(actual)); the fixture has \(kind(expected))"]
    }
}

private final class ShapeChecker {
    let fixture: Fixture
    private(set) var comparedCommands = Set<String>()
    private(set) var comparedEvents = Set<String>()
    private(set) var problems: [String] = []

    init(fixture: Fixture) {
        self.fixture = fixture
    }

    @discardableResult
    func command(_ client: HelperClient, _ name: String, _ params: [String: JSONValue] = [:]) throws -> JSONValue {
        let result = try client.send(name, params).unwrap()
        let entry = try #require(fixture.command(name))
        let expected = try #require(entry["response"]?["result"])
        let optional = Set(entry["optionalResultKeys"]?.arrayValue?.compactMap(\.stringValue) ?? [])
        problems += shapeMismatches(result, expected, optional: optional, path: name)
        comparedCommands.insert(name)
        return result
    }

    func event(_ received: ControlEvent) throws {
        let entry = try #require(fixture.event(received.name))
        let expected = try #require(entry["line"]?["data"])
        let optional = Set(entry["optionalDataKeys"]?.arrayValue?.compactMap(\.stringValue) ?? [])
        problems += shapeMismatches(received.data, expected, optional: optional, path: received.name)
        comparedEvents.insert(received.name)
    }

    func events(_ client: HelperClient) throws {
        for name in EventName.all {
            for received in client.events(named: name) { try event(received) }
        }
    }
}

private func exerciseDesktopCommands(_ checker: ShapeChecker, _ client: HelperClient) throws {
    try checker.command(client, CommandName.hello)
    try checker.command(client, CommandName.permissionsStatus)
    try checker.command(client, CommandName.micUsers)
    try checker.command(client, CommandName.audioDevices)
    try checker.command(client, CommandName.audioSetPreferredDevices, ["input": "test-microphone", "output": .null])
    try checker.command(client, CommandName.windowList)
    let front = try checker.command(client, CommandName.appFrontmost)
    let pid = try #require(front["app"]?["pid"]?.intValue)
    try checker.command(client, CommandName.appActivate, ["pid": .number(pid)])
}

private func exerciseHotkey(_ checker: ShapeChecker, _ client: HelperClient) throws {
    try checker.command(
        client, CommandName.hotkeySet, ["key": "F19", "modifiers": ["control", "option", "command", "shift"]])
    try checker.command(client, CommandName.testInjectHotkey, ["phase": "pressed"])
    try checker.command(client, CommandName.testInjectHotkey, ["phase": "released"])
    try checker.event(try client.waitForEvent(EventName.hotkeyReleased, timeout: 2))
    try checker.command(client, CommandName.hotkeyClear)
}

private func exerciseCapture(_ checker: ShapeChecker, _ client: HelperClient, wav: URL) throws {
    try checker.command(client, CommandName.testSetCaptureFile, ["path": .string(wav.path)])
    try checker.command(client, CommandName.captureSetVoiceProcessing, ["voiceProcessing": false])
    try checker.command(client, CommandName.captureStart)
    try checker.command(client, CommandName.captureStatus)
    try checker.event(try client.waitForEvent(EventName.captureClock, timeout: 2))
    try checker.command(
        client, CommandName.testSetAudioDevices,
        [
            "input": ["id": "headset-1", "name": "Office Headset", "transport": "bluetooth"],
            "output": ["id": "test-speakers", "name": "Test Speakers", "transport": "builtIn"],
            "inputs": [["id": "usb-mic", "name": "Desk Microphone", "transport": "usb"]], "outputs": [],
            "inputSampleRate": 16_000, "inputChannels": 1,
        ])
    try checker.event(try client.waitForEvent(EventName.audioDevicesChanged, timeout: 2))
    try checker.command(client, CommandName.captureStop)
}

private func exercisePlayback(_ checker: ShapeChecker, _ client: HelperClient, process: HelperProcess) throws
    -> UnixStreamSocket
{
    let short = SineTone(frequency: 440, amplitude: 0.5).samples(seconds: 0.3, sampleRate: 24_000)
    let first = try PlaybackWriter.stream(
        short, to: process.playbackPath, header: PlaybackHeader(sampleRate: 24_000, speech: "fixture-1"))
    try checker.event(try client.waitForEvent(EventName.playFinished, timeout: 3))
    first.close()
    try checker.command(client, CommandName.playStatus)

    let long = SineTone(frequency: 440, amplitude: 0.5).samples(seconds: 3, sampleRate: 16_000)
    let second = try PlaybackWriter.stream(long, to: process.playbackPath, closeWhenDone: false)
    try checker.event(
        try client.waitForEvent(EventName.playStarted, timeout: 3) { $0.data["speech"] != "fixture-1" })
    let refused = try UnixStreamSocket(path: process.playbackPath)
    try checker.event(try client.waitForEvent(EventName.playRefused, timeout: 2))
    refused.close()
    try checker.command(client, CommandName.playDuck, ["level": 0.5])
    try checker.command(client, CommandName.playUnduck)
    try checker.command(client, CommandName.playSetVolume, ["volume": 0.8])
    usleep(200_000)
    try checker.command(client, CommandName.playStop)
    try checker.event(try client.waitForEvent(EventName.playStopped, timeout: 2))
    usleep(200_000)
    try checker.command(client, CommandName.playTone, ["tone": "asleep"])
    _ = try client.waitForEvent(EventName.playFinished, timeout: 3) { $0.data["speech"]?.stringValue == "tone-1" }
    try checker.command(client, CommandName.urlOpen, ["url": "https://www.youtube.com"])
    return second
}

private func exerciseWindow(_ checker: ShapeChecker, _ client: HelperClient, directory: URL) throws {
    let page = directory.appendingPathComponent("face.html")
    try Data("<!doctype html><html><body>face</body></html>".utf8).write(to: page)
    try checker.command(client, CommandName.windowState)
    try checker.command(client, CommandName.windowInspect)
    try checker.command(client, CommandName.testWindowPointer, ["kind": "moved", "x": 0.5, "y": 0.5])
    try checker.command(client, CommandName.windowReplayDrag, ["x": 0.5, "y": 0.5])
    try checker.command(client, CommandName.windowSetGlass, ["material": "hudWindow"])
    try checker.command(
        client, CommandName.windowSetMenu,
        [
            "items": [
                ["id": "window.maximize", "label": "Maximizar"], ["separator": true],
                ["label": "Mais", "items": [["id": "ask.later", "label": "Perguntar depois"]]],
            ]
        ])
    try checker.command(
        client, CommandName.windowShow, ["url": .string(page.absoluteString), "token": "abc", "mode": "widget"])
    try checker.event(try client.waitForEvent(EventName.windowLoaded, timeout: 10))
    try checker.command(client, CommandName.testWindowScript, ["script": "location.hash"])
    try checker.command(client, CommandName.testWindowKey, ["key": "v"])
    try checker.command(client, CommandName.testWindowResignKey)
    try checker.command(client, CommandName.windowSetFrame, ["width": 400, "height": 150])
    try checker.command(client, CommandName.windowSetInteractive, ["interactive": true])
    try checker.command(client, CommandName.windowSetMode, ["mode": "window"])
    try checker.command(client, CommandName.windowPerform, ["action": "window.fullScreen"])
    try checker.command(client, CommandName.testMenuSelect, ["id": "ask.later"])
    try checker.event(try client.waitForEvent(EventName.windowMenuSelected, timeout: 2))
    try checker.command(client, CommandName.windowHide)
    try checker.command(client, CommandName.testWindowReopen)
    try checker.command(client, CommandName.windowFollowPerson)
}

@Suite(.serialized) struct TheRealHelperMatchesTheSharedFixture {
    @Test func everyMessageTheHelperSendsInTestModeHasTheFixtureShape() throws {
        let fixture = try Fixture()
        let checker = ShapeChecker(fixture: fixture)
        let directory = HelperProcess.temporaryDataDirectory(label: "fixture")
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let wav = directory.appendingPathComponent("in.wav")
        let tone = SineTone(frequency: 300, amplitude: 0.3).samples(seconds: 1.2, sampleRate: 48_000)
        try WAVAudio(sampleRate: 48_000, channels: 1, interleavedSamples: tone).encodedInt16().write(to: wav)
        let process = HelperProcess(
            binary: HelperProcess.locateBinary(packageRoot: packageRoot), dataDirectory: directory,
            extraArguments: [
                "--test-mode", "--capture-file", wav.path, "--playback-sink",
                directory.appendingPathComponent("out.wav").path,
            ])
        try process.start()
        defer {
            process.stop()
            process.removeDataDirectory()
        }
        let client = try process.connect()

        try exerciseDesktopCommands(checker, client)
        try exerciseHotkey(checker, client)
        try exerciseCapture(checker, client, wav: wav)
        let second = try exercisePlayback(checker, client, process: process)
        defer { second.close() }
        try exerciseWindow(checker, client, directory: directory)

        try checker.events(client)
        try checker.command(client, CommandName.quit)

        #expect(checker.problems == [])
        #expect(checker.comparedCommands == fixture.commandsRealInTestMode)
        #expect(checker.comparedEvents == fixture.eventsRealInTestMode)
    }
}
