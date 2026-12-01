import CoreAudio
import Foundation
import HelperClient
import HelperProtocol

let headsetToneSeconds = 0.4
let headsetCaptureSeconds = 2.5
let headsetProfileSettleMicroseconds: useconds_t = 8_000_000

func runningAudioDevices() -> [String] {
    var address = AudioObjectPropertyAddress(
        mSelector: kAudioHardwarePropertyDevices, mScope: kAudioObjectPropertyScopeGlobal,
        mElement: kAudioObjectPropertyElementMain)
    let system = AudioObjectID(kAudioObjectSystemObject)
    var size: UInt32 = 0
    guard AudioObjectGetPropertyDataSize(system, &address, 0, nil, &size) == noErr else { return [] }
    var objects = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
    guard AudioObjectGetPropertyData(system, &address, 0, nil, &size, &objects) == noErr else { return [] }
    return objects.filter { object in
        var running: UInt32 = 0
        var runningSize = UInt32(MemoryLayout<UInt32>.size)
        var runningAddress = AudioObjectPropertyAddress(
            mSelector: kAudioDevicePropertyDeviceIsRunningSomewhere, mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain)
        return AudioObjectGetPropertyData(object, &runningAddress, 0, nil, &runningSize, &running) == noErr
            && running != 0
    }.map { object in
        var uid: Unmanaged<CFString>?
        var uidSize = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
        var uidAddress = AudioObjectPropertyAddress(
            mSelector: kAudioDevicePropertyDeviceUID, mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain)
        var rate: Float64 = 0
        var rateSize = UInt32(MemoryLayout<Float64>.size)
        var rateAddress = AudioObjectPropertyAddress(
            mSelector: kAudioDevicePropertyNominalSampleRate, mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain)
        _ = AudioObjectGetPropertyData(object, &rateAddress, 0, nil, &rateSize, &rate)
        guard AudioObjectGetPropertyData(object, &uidAddress, 0, nil, &uidSize, &uid) == noErr, let uid else {
            return "\(object) at \(Int(rate)) Hz"
        }
        return "\(uid.takeRetainedValue() as String) at \(Int(rate)) Hz"
    }
}

final class RunningDeviceSampler {
    private let lock = NSLock()
    private var seen: [String] = []
    private var sampling = true

    func start() {
        Thread { [weak self] in
            while let self, self.isSampling {
                let running = runningAudioDevices()
                self.lock.lock()
                for device in running where !self.seen.contains(device) { self.seen.append(device) }
                self.lock.unlock()
                usleep(25_000)
            }
        }.start()
    }

    private var isSampling: Bool {
        lock.lock()
        defer { lock.unlock() }
        return sampling
    }

    func stop() -> [String] {
        lock.lock()
        defer { lock.unlock() }
        sampling = false
        return seen
    }
}

func headsetTone(_ rig: DeviceRig, label: String) throws {
    rig.client.discardEvents()
    let speech = "headset-\(label)"
    let writer = try rig.play(seconds: headsetToneSeconds, speech: speech)
    let sampler = RunningDeviceSampler()
    sampler.start()
    let (played, _) = rig.playback(speech, timeout: 8)
    let runningDuringTone = sampler.stop()
    writer.close()
    let outputLevel = rig.maximumOutputLevel()
    rig.record(
        "tone-\(label)", (played ?? 0) > 0 && outputLevel > 0,
        [
            "playedMs": played.map { .number($0) } ?? .null,
            "maximumOutputLevel": .number(outputLevel),
            "runningDevices": .array(runningDuringTone.map { .string($0) }),
        ])
}

func headsetCapture(_ rig: DeviceRig, voiceProcessing: Bool, label: String) throws {
    rig.client.discardEvents()
    let sampler = RunningDeviceSampler()
    sampler.start()
    let reply = try rig.client.send(
        CommandName.captureStart, ["voiceProcessing": .bool(voiceProcessing)], timeout: 20)
    let heard = rig.captured(for: headsetCaptureSeconds)
    let runningDuringCapture = sampler.stop()
    let nonZero = heard.filter { $0 != 0 }.count
    rig.record(
        "capture-\(label)", reply.failure == nil && !heard.isEmpty,
        [
            "error": reply.failure.map { .string($0.message) } ?? .null,
            "firstAudio": (try? reply.unwrap())?["firstAudio"] ?? .null,
            "samples": .number(Double(heard.count)),
            "nonZeroSamples": .number(Double(nonZero)),
            "levelDbfs": .number(levelDbfs(heard)),
            "runningDevices": .array(runningDuringCapture.map { .string($0) }),
        ])
}

func headsetWithTheBuiltInMicrophone(_ rig: DeviceRig) throws {
    let devices = try rig.client.send(CommandName.audioDevices).unwrap()
    let builtIn = devices["inputs"]?.arrayValue?.first { $0["transport"]?.stringValue == "builtIn" }
    guard let builtInID = builtIn?["id"]?.stringValue else {
        rig.record("output-only-headset", false, ["error": "no built-in microphone listed"])
        return
    }
    try rig.client.send(CommandName.audioSetPreferredDevices, ["input": .string(builtInID), "output": .null]).unwrap()
    usleep(headsetProfileSettleMicroseconds)
    try headsetCapture(rig, voiceProcessing: true, label: "vp-built-in-microphone")
    try headsetTone(rig, label: "built-in-microphone")
    _ = try rig.client.send(CommandName.captureStop, timeout: 10)
    try rig.client.send(CommandName.audioSetPreferredDevices, ["input": .null, "output": .null]).unwrap()
}

func headsetProbe(_ options: MeasureOptions) throws -> JSONValue {
    let rig = try DeviceRig(binary: options.binary)
    defer { rig.close() }
    try requireMicrophoneGranted(rig, asker: "the headset probe")
    try rig.client.send(CommandName.playSetVolume, ["volume": 0.5]).unwrap()
    rig.record("devices", true, try rig.client.send(CommandName.audioDevices).unwrap())
    try headsetTone(rig, label: "idle")
    try headsetCapture(rig, voiceProcessing: true, label: "vp")
    try headsetTone(rig, label: "during-vp")
    _ = try rig.client.send(CommandName.captureStop, timeout: 10)
    usleep(500_000)
    try headsetTone(rig, label: "after-vp")
    try headsetCapture(rig, voiceProcessing: false, label: "plain")
    try headsetTone(rig, label: "during-plain")
    _ = try rig.client.send(CommandName.captureStop, timeout: 10)
    try headsetWithTheBuiltInMicrophone(rig)
    let helperLog = rig.helper.log.split(separator: "\n").filter { !$0.hasPrefix("{") }.map {
        JSONValue.string(String($0))
    }
    return ["checks": .array(rig.checks), "failures": .number(rig.failures), "helperLog": .array(helperLog)]
}
