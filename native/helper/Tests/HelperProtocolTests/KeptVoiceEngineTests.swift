import Testing

@testable import HelperProtocol

private let builtIn = AudioDevice(id: "built-in", name: "MacBook Microphone", transport: .builtIn)
private let speakers = AudioDevice(id: "speakers", name: "MacBook Speakers", transport: .builtIn)
private let headset = AudioDevice(id: "headset", name: "Office Headset", transport: .bluetooth)
private let usbMicrophone = AudioDevice(id: "usb-mic", name: "USB Microphone", transport: .usb)

private let desk = AudioDeviceCatalog(
    defaults: AudioRoute(input: builtIn, output: speakers), inputs: [usbMicrophone], outputs: [])
private let onTheDesk = AudioDeviceChoice(catalog: desk, preference: .followDefaults)
private let withTheHeadset = AudioDeviceChoice(
    catalog: AudioDeviceCatalog(defaults: AudioRoute(input: headset, output: headset)), preference: .followDefaults)
private let deskMicrophoneWithTheHeadsetSpeakers = AudioDeviceChoice(
    catalog: AudioDeviceCatalog(defaults: AudioRoute(input: builtIn, output: headset)), preference: .followDefaults)
private let pinnedToTheUSBMicrophone = AudioDeviceChoice(
    catalog: desk, preference: AudioDevicePreference(input: "usb-mic", output: nil))

@Suite struct TheVoiceEngineIsKeptBetweenCaptures {
    @Test func aCaptureThatEndsOnTheSameDevicesKeepsItsEngineStopped() {
        #expect(KeptVoiceEngine.keepsAfterCapture(builtOn: onTheDesk, now: onTheDesk, stillRunning: true))
    }

    @Test func anEngineThatMacOSStoppedIsNotKept() {
        #expect(!KeptVoiceEngine.keepsAfterCapture(builtOn: onTheDesk, now: onTheDesk, stillRunning: false))
    }

    @Test func anEngineBuiltOnDevicesThatAreNoLongerChosenIsNotKept() {
        #expect(!KeptVoiceEngine.keepsAfterCapture(builtOn: onTheDesk, now: withTheHeadset, stillRunning: true))
        #expect(
            !KeptVoiceEngine.keepsAfterCapture(builtOn: onTheDesk, now: pinnedToTheUSBMicrophone, stillRunning: true))
    }

    @Test func anEngineOnABluetoothDeviceIsNotKeptSoTheHeadsetLeavesItsCallProfile() {
        #expect(!KeptVoiceEngine.keepsAfterCapture(builtOn: withTheHeadset, now: withTheHeadset, stillRunning: true))
        #expect(
            !KeptVoiceEngine.keepsAfterCapture(
                builtOn: deskMicrophoneWithTheHeadsetSpeakers, now: deskMicrophoneWithTheHeadsetSpeakers,
                stillRunning: true))
    }

    @Test func aKeptEngineIsReleasedWhenTheDevicesChange() {
        #expect(KeptVoiceEngine.staysKept(keptOn: onTheDesk, now: onTheDesk))
        #expect(!KeptVoiceEngine.staysKept(keptOn: onTheDesk, now: withTheHeadset))
        #expect(!KeptVoiceEngine.staysKept(keptOn: onTheDesk, now: deskMicrophoneWithTheHeadsetSpeakers))
        #expect(!KeptVoiceEngine.staysKept(keptOn: onTheDesk, now: pinnedToTheUSBMicrophone))
    }

    @Test func theNextCaptureRestartsTheKeptEngineWhenTheDevicesAreTheSame() {
        #expect(KeptVoiceEngine.restarts(keptOn: onTheDesk, wanted: onTheDesk))
        #expect(KeptVoiceEngine.restarts(keptOn: withTheHeadset, wanted: withTheHeadset))
    }

    @Test func theNextCaptureBuildsANewEngineWhenTheDevicesChangedOrNothingWasKept() {
        #expect(!KeptVoiceEngine.restarts(keptOn: onTheDesk, wanted: withTheHeadset))
        #expect(!KeptVoiceEngine.restarts(keptOn: onTheDesk, wanted: pinnedToTheUSBMicrophone))
        #expect(!KeptVoiceEngine.restarts(keptOn: nil, wanted: onTheDesk))
    }

    @Test func theFirstAudioReportSaysWhetherTheEngineWasKeptOrBuilt() {
        let kept = CaptureFirstAudio(
            afterNanoseconds: 190_000_000, attempts: 1, engineRestarts: 0, input: builtIn, inputFormat: nil,
            engine: .kept)
        let built = CaptureFirstAudio(
            afterNanoseconds: 1_100_000_000, attempts: 1, engineRestarts: 0, input: builtIn, inputFormat: nil,
            engine: .built)
        let simulated = CaptureFirstAudio(
            afterNanoseconds: 0, attempts: 1, engineRestarts: 0, input: nil, inputFormat: nil)
        #expect(kept.json["engine"] == "kept")
        #expect(built.json["engine"] == "built")
        #expect(simulated.json["engine"] == .null)
    }
}
