import Foundation
import HelperClient
import HelperProtocol

let startProbeCaptureSeconds = 0.6
let startProbeIdleMicroseconds: useconds_t = 2_500_000
let startProbeQuickPressMicroseconds: useconds_t = 300_000
let startProbeSettleMicroseconds: useconds_t = 1_500_000

struct PressTiming {
    let replyMs: Double
    let audioFromMs: Double?
    let firstAudio: JSONValue
    let levelDbfs: Double
    let releasedAfterStop: Bool
}

func pressAndRelease(_ rig: DeviceRig) throws -> PressTiming {
    rig.client.discardEvents()
    let pressedAt = uptimeNanoseconds()
    let reply = try rig.client.send(CommandName.captureStart, ["voiceProcessing": true], timeout: 20).unwrap()
    let replyMs = Double(uptimeNanoseconds() - pressedAt) / 1e6
    let heard = rig.captured(for: startProbeCaptureSeconds)
    let firstClock = try? rig.client.waitForEvent(EventName.captureClock, timeout: 1) {
        $0.data["frame"]?.doubleValue == 0
    }
    let stop = try rig.client.send(CommandName.captureStop, timeout: 10).unwrap()
    let audioFrom = firstClock?.data["uptimeNs"]?.doubleValue.map { ($0 - Double(pressedAt)) / 1e6 }
    return PressTiming(
        replyMs: tenths(replyMs), audioFromMs: audioFrom.map(tenths), firstAudio: reply["firstAudio"] ?? .null,
        levelDbfs: levelDbfs(heard), releasedAfterStop: stop["released"]?.boolValue ?? false)
}

private func tenths(_ milliseconds: Double) -> Double {
    (milliseconds * 10).rounded() / 10
}

func recordPress(_ rig: DeviceRig, label: String, _ timing: PressTiming) {
    rig.record(
        "press-\(label)",
        timing.levelDbfs > noiseFloorBoundDbfs && timing.releasedAfterStop,
        [
            "replyMs": .number(timing.replyMs),
            "audioFromMs": timing.audioFromMs.map(JSONValue.number) ?? .null,
            "firstAudio": timing.firstAudio,
            "levelDbfs": .number(timing.levelDbfs),
            "releasedAfterStop": .bool(timing.releasedAfterStop),
        ])
}

func idleHoldsNothing(_ rig: DeviceRig, label: String) throws {
    usleep(startProbeSettleMicroseconds)
    let held = try rig.held()
    let observed = try rig.observerSeesHelper()
    rig.record("idle-\(label)", !held && !observed, ["held": .bool(held), "otherProcessSawIt": .bool(observed)])
}

func startProbe(_ options: MeasureOptions) throws -> JSONValue {
    let rig = try DeviceRig(binary: options.binary)
    defer { rig.close() }
    try requireMicrophoneGranted(rig, asker: "the start probe")
    rig.record("devices", true, try rig.client.send(CommandName.audioDevices).unwrap())
    try idleHoldsNothing(rig, label: "before-the-first-press")
    var later: [Double] = []
    var laterAudioFrom: [Double] = []
    for press in 0..<max(2, options.runs) {
        let timing = try pressAndRelease(rig)
        recordPress(rig, label: press == 0 ? "first" : "\(press)", timing)
        if press > 0 {
            later.append(timing.replyMs)
            if let audioFrom = timing.audioFromMs { laterAudioFrom.append(audioFrom) }
        }
        try idleHoldsNothing(rig, label: "after-press-\(press)")
        usleep(startProbeIdleMicroseconds)
    }
    let quick = try pressAndRelease(rig)
    usleep(startProbeQuickPressMicroseconds)
    let quickAgain = try pressAndRelease(rig)
    recordPress(rig, label: "quick", quick)
    recordPress(rig, label: "quick-again", quickAgain)
    try idleHoldsNothing(rig, label: "at-the-end")
    let helperLog = rig.helper.log.split(separator: "\n").filter { !$0.hasPrefix("{") }.map {
        JSONValue.string(String($0))
    }
    return [
        "checks": .array(rig.checks), "failures": .number(rig.failures),
        "laterPressReplyMs": summary(later), "laterPressAudioFromMs": summary(laterAudioFrom),
        "helperLog": .array(helperLog),
    ]
}
