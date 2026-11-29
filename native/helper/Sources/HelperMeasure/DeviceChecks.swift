import Foundation
import HelperClient
import HelperProtocol

let voiceUnitStartGapLimitMs = 1_000.0
let noiseFloorBoundDbfs = -90.0
let echoToneFrequency = 1_000.0
let echoRiseBoundDb = 6.0

func levelDbfs(_ samples: [Float]) -> Double {
    PCM.decibelsFullScale(rootMeanSquare: PCM.rootMeanSquare(samples))
}

func toneDb(_ samples: [Float]) -> Double {
    guard !samples.isEmpty else { return -120 }
    let amplitude = Goertzel.amplitude(
        of: echoToneFrequency, in: samples[...], sampleRate: Double(StreamFormat.sampleRate))
    return amplitude > 0 ? max(-120, 20 * log10(amplitude)) : -120
}

func devices(_ options: MeasureOptions) throws -> JSONValue {
    let rig = try DeviceRig(binary: options.binary)
    defer { rig.close() }
    try requireMicrophoneGranted(rig, asker: "the devices test")
    try rig.client.send(CommandName.playSetVolume, ["volume": 0.5]).unwrap()

    for voiceProcessing in [false, true] {
        try checkCaptureStartsDuringPlayback(rig, voiceProcessing: voiceProcessing)
    }
    for voiceProcessing in [false, true] {
        try checkPlaybackStartsDuringCapture(rig, voiceProcessing: voiceProcessing)
    }
    try checkVoiceProcessingToggle(rig)
    try checkStopReleasesTheDevice(rig)
    try checkStartAndStopCycles(rig)
    try checkTheCompactWindow(rig)
    return ["checks": .array(rig.checks), "failures": .number(rig.failures)]
}

func requireMicrophoneGranted(_ rig: DeviceRig, asker: String) throws {
    let microphone = try rig.client.send(CommandName.permissionsStatus, ["includeNotifications": false]).unwrap()[
        "microphone"]?.stringValue
    guard microphone == "granted" else {
        throw ClientError("the microphone is \(microphone ?? "unknown") for this process; \(asker) never asks for it")
    }
}

func checkCaptureStartsDuringPlayback(_ rig: DeviceRig, voiceProcessing: Bool) throws {
    let label = voiceProcessing ? "vp" : "plain"
    rig.client.discardEvents()
    let speech = "during-\(label)"
    let writer = try rig.play(seconds: 1.5, speech: speech)
    usleep(300_000)
    let start = try rig.startCapture(voiceProcessing: voiceProcessing)
    let heard = rig.captured(for: 0.5)
    let level = levelDbfs(heard)
    let (played, gap) = rig.playback(speech, timeout: 6)
    writer.close()
    try rig.client.send(CommandName.captureStop).unwrap()
    rig.record(
        "capture starts during playback (\(label))",
        start.ok && level > noiseFloorBoundDbfs && abs((played ?? 0) - 1_500) < 2
            && (gap ?? 9_999) < voiceUnitStartGapLimitMs,
        [
            "startOk": .bool(start.ok), "startMs": .number(start.milliseconds), "error": .optional(start.error),
            "samples": .number(heard.count), "capturedDbfs": .number(level),
            "playedMs": played.map(JSONValue.number) ?? .null, "gapMs": gap.map(JSONValue.number) ?? .null,
        ])
    usleep(200_000)
}

func checkPlaybackStartsDuringCapture(_ rig: DeviceRig, voiceProcessing: Bool) throws {
    let label = voiceProcessing ? "vp" : "plain"
    rig.client.discardEvents()
    let start = try rig.startCapture(voiceProcessing: voiceProcessing)
    _ = rig.captured(for: 0.3)
    let baseline = rig.captured(for: 0.8)
    let speech = "over-capture-\(label)"
    let writer = try rig.playTone(seconds: 1.2, speech: speech)
    _ = rig.captured(for: 0.2)
    let during = rig.captured(for: 0.8)
    let played = rig.playedMilliseconds(speech, timeout: 6)
    writer.close()
    let output = rig.maximumOutputLevel()
    try rig.client.send(CommandName.captureStop).unwrap()
    let floor = levelDbfs(baseline)
    let rise = toneDb(during) - toneDb(baseline)
    let echoMustRise = !voiceProcessing
    rig.record(
        "playback starts during capture (\(label))",
        start.ok && floor > noiseFloorBoundDbfs && levelDbfs(during) > noiseFloorBoundDbfs
            && (!echoMustRise || rise > echoRiseBoundDb) && abs((played ?? 0) - 1_200) < 2 && output > 0.001,
        [
            "startOk": .bool(start.ok), "error": .optional(start.error),
            "noiseFloorDbfs": .number(floor), "capturedDuringPlaybackDbfs": .number(levelDbfs(during)),
            "toneBeforeDb": .number(toneDb(baseline)), "toneDuringDb": .number(toneDb(during)),
            "ownVoiceRiseDb": .number(rise),
            "playedMs": played.map(JSONValue.number) ?? .null, "maximumOutputLevel": .number(output),
        ])
    usleep(200_000)
}

func checkVoiceProcessingToggle(_ rig: DeviceRig) throws {
    rig.client.discardEvents()
    let toggleStart = try rig.startCapture(voiceProcessing: false)
    let speech = "toggled"
    let writer = try rig.play(seconds: 8, speech: speech)
    usleep(100_000)
    usleep(300_000)
    var toggles: [JSONValue] = []
    var togglesOk = toggleStart.ok
    for enabled in [true, false, true] {
        let began = uptimeNanoseconds()
        let reply = try rig.client.send(
            CommandName.captureSetVoiceProcessing, ["voiceProcessing": .bool(enabled)], timeout: 10)
        let milliseconds = Double(uptimeNanoseconds() - began) / 1e6
        let level = levelDbfs(rig.captured(for: 0.4))
        togglesOk = togglesOk && reply.failure == nil && level > noiseFloorBoundDbfs
        toggles.append([
            "voiceProcessing": .bool(enabled), "ok": .bool(reply.failure == nil), "switchMs": .number(milliseconds),
            "capturedDbfs": .number(level),
        ])
    }
    let (toggledPlayed, toggledGap) = rig.playback(speech, timeout: 20)
    writer.close()
    try rig.client.send(CommandName.captureStop).unwrap()
    let toggleGapLimit = Double(toggles.count) * voiceUnitStartGapLimitMs
    rig.record(
        "voice processing toggled during capture and playback",
        togglesOk && abs((toggledPlayed ?? 0) - 8_000) < 2 && (toggledGap ?? 9_999) < toggleGapLimit,
        [
            "toggles": .array(toggles), "playedMs": toggledPlayed.map(JSONValue.number) ?? .null,
            "gapMs": toggledGap.map(JSONValue.number) ?? .null,
        ])
    try rig.client.send(CommandName.captureSetVoiceProcessing, ["voiceProcessing": false]).unwrap()
}

func checkStopReleasesTheDevice(_ rig: DeviceRig) throws {
    let muteStart = try rig.startCapture(voiceProcessing: true)
    let muteFloor = levelDbfs(rig.captured(for: 0.4))
    let heldWhile = try rig.held()
    usleep(2_500_000)
    let observedWhile = try rig.observerSeesHelper()
    let stopReply = try rig.client.send(CommandName.captureStop).unwrap()
    usleep(2_500_000)
    let heldAfter = try rig.held()
    let observedAfter = try rig.observerSeesHelper()
    rig.record(
        "stopping releases the device, and the system agrees",
        muteStart.ok && muteFloor > noiseFloorBoundDbfs && heldWhile && observedWhile && !heldAfter && !observedAfter
            && stopReply["released"] == true,
        [
            "noiseFloorDbfs": .number(muteFloor),
            "heldWhileCapturing": .bool(heldWhile), "otherProcessSawItWhileCapturing": .bool(observedWhile),
            "heldAfterStop": .bool(heldAfter), "otherProcessSawItAfterStop": .bool(observedAfter),
        ])
}

func checkStartAndStopCycles(_ rig: DeviceRig) throws {
    var cycles: [JSONValue] = []
    var cyclesOk = true
    for cycle in 0..<20 {
        let voiceProcessing = cycle % 2 == 1
        let start = try rig.startCapture(voiceProcessing: voiceProcessing)
        let level = levelDbfs(rig.captured(for: 0.25))
        let stop = try rig.client.send(CommandName.captureStop).unwrap()
        let released = stop["released"]?.boolValue ?? false
        cyclesOk = cyclesOk && start.ok && level > noiseFloorBoundDbfs && released
        cycles.append([
            "vp": .bool(voiceProcessing), "ok": .bool(start.ok && level > noiseFloorBoundDbfs),
            "startMs": .number(start.milliseconds), "capturedDbfs": .number(level), "released": .bool(released),
        ])
    }
    usleep(2_500_000)
    let observedAtEnd = try rig.observerSeesHelper()
    let startTimes = cycles.compactMap { $0["startMs"]?.doubleValue }
    let cycleLevels = cycles.compactMap { $0["capturedDbfs"]?.doubleValue }
    rig.record(
        "20 start and stop cycles", cyclesOk && !observedAtEnd,
        [
            "capturedDbfs": summary(cycleLevels),
            "cycles": .number(cycles.count),
            "failed": .number(cycles.filter { $0["ok"] != true || $0["released"] != true }.count),
            "startMs": summary(startTimes), "otherProcessSawItAtEnd": .bool(observedAtEnd),
        ])
}

func writeFacePage(in directory: URL) throws -> URL {
    let url = directory.appendingPathComponent("face.html")
    let html = """
        <!doctype html><html><body style="margin:0;background:transparent;font:13px -apple-system">
        <div data-window-drag style="position:fixed;inset:0;display:grid;place-items:center;color:white">
          <button style="background:none;border:1px solid #fff8;color:white;border-radius:12px">Falar</button>
        </div></body></html>
        """
    try Data(html.utf8).write(to: url)
    return url
}

let faceDragDistance = (x: -120.0, y: 60.0)

func checkTheCompactWindow(_ rig: DeviceRig) throws {
    let page = try writeFacePage(in: rig.helper.dataDirectory)
    try rig.client.send(CommandName.windowShow, ["url": .string(page.absoluteString), "mode": "widget"]).unwrap()
    _ = try? rig.client.waitForEvent(EventName.windowLoaded, timeout: 10)
    usleep(500_000)
    var inspected = try rig.client.send(CommandName.windowInspect).unwrap()
    let deadline = Date().addingTimeInterval(5)
    while (inspected["pageLayout"]?["dragAreas"]?.doubleValue ?? 0) < 1, Date() < deadline {
        usleep(50_000)
        inspected = try rig.client.send(CommandName.windowInspect).unwrap()
    }
    let dragged = try rig.client.send(
        CommandName.windowReplayDrag,
        ["x": 0.5, "y": 0.85, "dx": .number(faceDragDistance.x), "dy": .number(faceDragDistance.y)]
    ).unwrap()
    let movedX = (dragged["after"]?["x"]?.doubleValue ?? 0) - (dragged["before"]?["x"]?.doubleValue ?? 0)
    let movedY = (dragged["after"]?["y"]?.doubleValue ?? 0) - (dragged["before"]?["y"]?.doubleValue ?? 0)
    let pressed = try rig.client.send(CommandName.windowReplayDrag, ["x": 0.5, "y": 0.5]).unwrap()
    let frameAfter = try rig.client.send(CommandName.windowState).unwrap()["frame"]
    rig.record(
        "dragging the face moves the real window, and a press on a control does not",
        movedX == faceDragDistance.x && movedY == faceDragDistance.y
            && dragged["reachedPage"] == false && pressed["after"] == pressed["before"]
            && pressed["reachedPage"] == true
            && frameAfter?["x"]?.doubleValue == dragged["after"]?["x"]?.doubleValue,
        [
            "dragged": dragged, "pressedOnControl": pressed, "frameAfter": frameAfter ?? .null,
        ])
    try rig.client.send(CommandName.windowHide).unwrap()
    let ok =
        inspected["windowUnderCenter"] == true && inspected["windowUnderCorner"] == false
        && inspected["hitCenterIsPage"] == true && inspected["ignoresMouseEvents"] == false
        && inspected["canBecomeKey"] == false && inspected["glass"]?["masked"] == true && inspected["square"] == true
    rig.record("the compact window takes the mouse inside its circle only", ok, ["inspected": inspected])
}
