import Testing

@testable import HelperProtocol

private let headsetInput = AudioDevice(id: "jbl:input", name: "JBL Live 780NC", transport: .bluetooth)
private let headsetOutput = AudioDevice(id: "jbl:output", name: "JBL Live 780NC", transport: .bluetooth)
private let headphonesOutput = AudioDevice(id: "buds:output", name: "Sport Buds", transport: .bluetooth)
private let builtInMicrophone = AudioDevice(id: "mic", name: "MacBook Microphone", transport: .builtIn)
private let builtInSpeakers = AudioDevice(id: "speakers", name: "MacBook Speakers", transport: .builtIn)

private let narrowbandCall = AudioStreamFormat(sampleRate: 8_000, channels: 1)
private let widebandCall = AudioStreamFormat(sampleRate: 16_000, channels: 1)
private let voiceUnitTap = AudioStreamFormat(sampleRate: 16_000, channels: 2)
private let superWidebandCall = AudioStreamFormat(sampleRate: 32_000, channels: 1)
private let music = AudioStreamFormat(sampleRate: 44_100, channels: 2)
private let speakers = AudioStreamFormat(sampleRate: 48_000, channels: 2)

@Suite struct BluetoothProfileFollowsTheFormat {
    @Test func aHeadsetAtACallRateIsOnItsCallProfile() {
        #expect(BluetoothProfile.of(headsetInput, format: narrowbandCall) == .call)
        #expect(BluetoothProfile.of(headsetInput, format: widebandCall) == .call)
        #expect(BluetoothProfile.of(headsetOutput, format: superWidebandCall) == .call)
    }

    @Test func aHeadsetAtAMusicRateIsOnItsMusicProfile() {
        #expect(BluetoothProfile.of(headsetOutput, format: music) == .music)
        #expect(BluetoothProfile.of(headsetOutput, format: speakers) == .music)
    }

    @Test func aDeviceThatIsNotBluetoothHasNoProfile() {
        #expect(BluetoothProfile.of(builtInMicrophone, format: widebandCall) == nil)
        #expect(BluetoothProfile.of(builtInSpeakers, format: speakers) == nil)
    }

    @Test func aFormatWithNoRateOrNoChannelsSaysNothingAboutTheProfile() {
        #expect(BluetoothProfile.of(headsetOutput, format: nil) == nil)
        #expect(BluetoothProfile.of(headsetOutput, format: AudioStreamFormat(sampleRate: 0, channels: 0)) == nil)
        #expect(BluetoothProfile.of(headsetOutput, format: AudioStreamFormat(sampleRate: 44_100, channels: 0)) == nil)
    }
}

@Suite struct EngineReportNamesDeviceAndFormat {
    @Test func theSpeechOnAHeadsetInItsMusicProfile() {
        let report = AudioEngineReport(
            role: .output, input: nil, output: AudioEndpoint(device: headsetOutput, format: music))
        #expect(
            report.logLine == "output engine started: output JBL Live 780NC (bluetooth, music profile, 44100 Hz x2)")
        #expect(report.json["role"] == "output")
        #expect(report.json["input"] == .null)
        #expect(report.json["output"]?["profile"] == "music")
        #expect(report.json["output"]?["format"]?["sampleRate"] == 44_100)
        #expect(report.json["output"]?["device"]?["id"] == "jbl:output")
    }

    @Test func theVoiceUnitOnAHeadsetMovesBothSidesToTheCallProfile() {
        let report = AudioEngineReport(
            role: .voice, input: AudioEndpoint(device: headsetInput, format: voiceUnitTap),
            output: AudioEndpoint(device: headsetOutput, format: widebandCall))
        #expect(
            report.logLine
                == "voice engine started: input JBL Live 780NC (bluetooth, call profile, 16000 Hz x2), "
                + "output JBL Live 780NC (bluetooth, call profile, 16000 Hz x1)")
        #expect(report.json["input"]?["profile"] == "call")
        #expect(report.json["output"]?["profile"] == "call")
    }

    @Test func aProfileSwitchMidSessionShowsInTheRebuiltEngine() {
        let beforeTheMicrophoneOpened = AudioEndpoint(device: headsetOutput, format: music)
        let afterTheMicrophoneOpened = AudioEndpoint(device: headsetOutput, format: widebandCall)
        #expect(beforeTheMicrophoneOpened.profile == .music)
        #expect(afterTheMicrophoneOpened.profile == .call)
        #expect(beforeTheMicrophoneOpened != afterTheMicrophoneOpened)
        #expect(afterTheMicrophoneOpened.description == "JBL Live 780NC (bluetooth, call profile, 16000 Hz x1)")
    }

    @Test func headphonesWithoutAMicrophoneKeepTheMusicProfileWhileTheMacMicrophoneListens() {
        let report = AudioEngineReport(
            role: .voice,
            input: AudioEndpoint(device: builtInMicrophone, format: AudioStreamFormat(sampleRate: 48_000, channels: 1)),
            output: AudioEndpoint(device: headphonesOutput, format: music))
        #expect(report.json["input"]?["profile"] == .null)
        #expect(report.json["output"]?["profile"] == "music")
        #expect(
            report.logLine
                == "voice engine started: input MacBook Microphone (builtIn, 48000 Hz x1), "
                + "output Sport Buds (bluetooth, music profile, 44100 Hz x2)")
    }

    @Test func anEngineOnTheDefaultDeviceWithAnUnknownFormatStillSaysWhatItKnows() {
        #expect(AudioEndpoint(device: nil, format: nil).description == "the default device")
        #expect(AudioEndpoint(device: nil, format: speakers).description == "the default device (48000 Hz x2)")
    }

    @Test func aFailureNamesTheEngineAndTheReason() {
        let failure = AudioEngineFailure(role: .output, message: "The audio engine did not start: busy")
        #expect(failure.logLine == "output engine failed: The audio engine did not start: busy")
        #expect(failure.json["role"] == "output")
        #expect(failure.json["message"] == "The audio engine did not start: busy")
    }
}
