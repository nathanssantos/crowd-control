import Foundation
import HelperClient
import HelperProtocol
import Testing

private let captureBytesPerSecond = 32_000
private let toneFrequency = 440.0
private let toneAmplitude: Float = 0.5

private let headset: JSONValue = ["id": "headset-1", "name": "Office Headset", "transport": "bluetooth"]
private let builtInMicrophone: JSONValue = [
    "id": "built-in-mic", "name": "Built-in Microphone", "transport": "builtIn",
]
private let speakers: JSONValue = ["id": "test-speakers", "name": "Test Speakers", "transport": "builtIn"]
private let headphones: JSONValue = ["id": "headphones-1", "name": "Desk Headphones", "transport": "usb"]
private let testMicrophone: JSONValue = ["id": "test-microphone", "name": "Test Microphone", "transport": "builtIn"]
private let micLessHeadphones: JSONValue = [
    "id": "wireless-headphones", "name": "Wireless Headphones", "transport": "bluetooth",
]

private func code(_ reply: ControlReply) -> String? { reply.failure?.code }

private func toneFile(seconds: Double) -> (URL) throws -> [String] {
    { directory in
        let tone = SineTone(frequency: toneFrequency, amplitude: toneAmplitude).samples(
            seconds: seconds, sampleRate: 48_000)
        return [
            "--capture-file",
            try writeWAV(WAVAudio(sampleRate: 48_000, channels: 1, interleavedSamples: tone), into: directory),
        ]
    }
}

private func toneAmplitudeHeard(in capture: Data, fromSecond start: Double, toSecond end: Double) -> Double {
    let samples = PCM.floats(fromInt16LittleEndian: capture)
    let first = min(samples.count, Int(start * 16_000))
    let last = min(samples.count, Int(end * 16_000))
    return Goertzel.amplitude(of: toneFrequency, in: samples[first..<last], sampleRate: 16_000)
}

private func expectWholeCapture(_ reader: CaptureReader, seconds: Double, session: Session) throws {
    let expectedBytes = Int(seconds * Double(captureBytesPerSecond))
    reader.read(for: seconds + 3) { $0.count >= expectedBytes - 1_600 }
    let stopped = try session.client.waitForEvent(EventName.captureStopped, timeout: 3)
    #expect(stopped.data["reason"] == "sourceEnded")
    reader.read(for: 0.2)
    #expect(abs(reader.data.count - expectedBytes) < 1_600)
}

@Suite(.serialized) struct HelperFollowsTheAudioDevices {
    @Test func audioDevicesNamesTheSimulatedDefaultsAndTheSettingRoundTrips() throws {
        try withHelper("devices") { session throws in
            let initial = try session.client.send(CommandName.audioDevices).unwrap()
            #expect(initial["input"]?["name"] == "Test Microphone")
            #expect(initial["output"]?["name"] == "Test Speakers")
            let set = try session.client.send(
                CommandName.testSetAudioDevices, ["input": headset, "output": headphones]
            ).unwrap()
            #expect(set["input"]?["transport"] == "bluetooth")
            let changed = try session.client.waitForEvent(EventName.audioDevicesChanged, timeout: 2)
            #expect(changed.data["input"]?["name"] == "Office Headset")
            #expect(changed.data["output"]?["name"] == "Desk Headphones")
            #expect(try session.client.send(CommandName.audioDevices).unwrap()["output"]?["id"] == "headphones-1")
            try session.client.send(CommandName.testSetAudioDevices, ["input": .null, "output": headphones]).unwrap()
            let lost = try session.client.waitForEvent(EventName.audioDevicesChanged, timeout: 2)
            #expect(lost.data["input"] == .null)
        }
    }

    @Test func badSimulatedDevicesAreRefused() throws {
        try withHelper("baddevices") { session throws in
            let client = session.client
            #expect(code(try client.send(CommandName.testSetAudioDevices, ["input": "mic"])) == ErrorCode.invalidParam)
            #expect(
                code(try client.send(CommandName.testSetAudioDevices, ["input": ["name": "no id"]]))
                    == ErrorCode.invalidParam)
            #expect(
                code(try client.send(CommandName.testSetAudioDevices, ["input": ["id": "x", "transport": "radio"]]))
                    == ErrorCode.invalidParam)
            #expect(
                code(try client.send(CommandName.testSetAudioDevices, ["inputSampleRate": 4_000]))
                    == ErrorCode.invalidParam)
            #expect(
                code(try client.send(CommandName.testSetAudioDevices, ["inputSampleRate": 16_000, "inputChannels": 9]))
                    == ErrorCode.invalidParam)
            #expect(
                code(try client.send(CommandName.testSetAudioDevices, ["inputChannels": 2])) == ErrorCode.missingParam)
        }
    }

    @Test func liveModeReportsItsDevicesAndRefusesToSimulateThem() throws {
        try withHelper("livedevices", testMode: false) { session throws in
            let devices = try session.client.send(CommandName.audioDevices).unwrap()
            #expect(
                devices.objectValue?.keys.sorted() == [
                    "input", "inputs", "output", "outputs", "preferredInput", "preferredOutput",
                ])
            #expect(
                code(try session.client.send(CommandName.testSetAudioDevices, ["input": headset]))
                    == ErrorCode.testModeOnly)
        }
    }

    @Test func aNewDefaultInputMidCaptureRebuildsTheCaptureAndTheWholeRecordingArrives() throws {
        try withHelper("switchinput", files: toneFile(seconds: 2)) { session throws in
            let reader = try CaptureReader(path: session.process.capturePath)
            defer { reader.close() }
            usleep(50_000)
            try session.client.send(CommandName.captureStart).unwrap()
            reader.read(for: 0.5)
            try session.client.send(CommandName.testSetAudioDevices, ["input": headset, "output": speakers]).unwrap()
            let changed = try session.client.waitForEvent(EventName.audioDevicesChanged, timeout: 2)
            #expect(changed.data["input"]?["id"] == "headset-1")
            #expect(try session.client.send(CommandName.captureStatus).unwrap()["capturing"] == true)
            try expectWholeCapture(reader, seconds: 2, session: session)
        }
    }

    @Test func aHeadsetThatDisappearsFallsBackToTheNewDefaultAndNoInputAtAllWaitsForOne() throws {
        try withHelper("fallback", files: toneFile(seconds: 2.5)) { session throws in
            let client = session.client
            try client.send(CommandName.testSetAudioDevices, ["input": headset, "output": speakers]).unwrap()
            _ = try client.waitForEvent(EventName.audioDevicesChanged, timeout: 2)
            let reader = try CaptureReader(path: session.process.capturePath)
            defer { reader.close() }
            usleep(50_000)
            try client.send(CommandName.captureStart).unwrap()
            reader.read(for: 0.4)
            try client.send(CommandName.testSetAudioDevices, ["input": builtInMicrophone, "output": speakers]).unwrap()
            let fallback = try client.waitForEvent(EventName.audioDevicesChanged, timeout: 2)
            #expect(fallback.data["input"]?["id"] == "built-in-mic")
            reader.read(for: 0.4)
            try client.send(CommandName.testSetAudioDevices, ["input": .null, "output": speakers]).unwrap()
            _ = try client.waitForEvent(EventName.audioDevicesChanged, timeout: 2) { $0.data["input"] == .null }
            reader.read(for: 0.3)
            let heardBeforeTheGap = reader.data.count
            reader.read(for: 0.6)
            #expect(reader.data.count == heardBeforeTheGap)
            #expect(try client.send(CommandName.captureStatus).unwrap()["capturing"] == true)
            try client.send(CommandName.testSetAudioDevices, ["input": builtInMicrophone, "output": speakers]).unwrap()
            try expectWholeCapture(reader, seconds: 2.5, session: session)
        }
    }

    @Test func aNarrowbandHeadsetAndAStereoInterfaceAreBothResampledToSixteenKilohertzMono() throws {
        try withHelper("resample", files: toneFile(seconds: 3)) { session throws in
            let client = session.client
            let reader = try CaptureReader(path: session.process.capturePath)
            defer { reader.close() }
            usleep(50_000)
            try client.send(CommandName.captureStart).unwrap()
            reader.read(for: 0.5)
            try client.send(
                CommandName.testSetAudioDevices,
                ["input": headset, "output": speakers, "inputSampleRate": 8_000, "inputChannels": 1]
            ).unwrap()
            reader.read(for: 1.0)
            let interface: JSONValue = ["id": "interface-1", "name": "Studio Interface", "transport": "usb"]
            try client.send(
                CommandName.testSetAudioDevices,
                ["input": interface, "output": speakers, "inputSampleRate": 44_100, "inputChannels": 2]
            ).unwrap()
            try expectWholeCapture(reader, seconds: 3, session: session)
            let narrowband = toneAmplitudeHeard(in: reader.data, fromSecond: 1.0, toSecond: 1.4)
            let stereo = toneAmplitudeHeard(in: reader.data, fromSecond: 2.3, toSecond: 2.9)
            #expect(abs(narrowband - Double(toneAmplitude)) < 0.05)
            #expect(abs(stereo - Double(toneAmplitude)) < 0.05)
        }
    }

    @Test func aNewDefaultOutputMidSpeechKeepsPlayingThatSpeechToTheEnd() throws {
        try withHelper("switchoutput") { session throws in
            let tone = SineTone(frequency: toneFrequency, amplitude: toneAmplitude).samples(
                seconds: 1.5, sampleRate: 16_000)
            let writer = try PlaybackWriter.stream(tone, to: session.process.playbackPath)
            defer { writer.close() }
            _ = try session.client.waitForEvent(EventName.playStarted, timeout: 3)
            usleep(400_000)
            try session.client.send(
                CommandName.testSetAudioDevices, ["input": builtInMicrophone, "output": headphones]
            ).unwrap()
            let changed = try session.client.waitForEvent(EventName.audioDevicesChanged, timeout: 2)
            #expect(changed.data["output"]?["name"] == "Desk Headphones")
            let finished = try session.client.waitForEvent(EventName.playFinished, timeout: 4)
            let played = try #require(finished.data["playedMs"]?.doubleValue)
            #expect(abs(played - 1_500) < 30)
        }
    }

    @Test func headphonesWithoutAMicrophoneTakeTheSpeechWhileTheCaptureStaysOnTheDefaultInput() throws {
        try withHelper("outputonly", files: toneFile(seconds: 2.5)) { session throws in
            let client = session.client
            let reader = try CaptureReader(path: session.process.capturePath)
            defer { reader.close() }
            usleep(50_000)
            try client.send(CommandName.captureStart).unwrap()
            let speech = SineTone(frequency: toneFrequency, amplitude: toneAmplitude).samples(
                seconds: 1.5, sampleRate: 16_000)
            let writer = try PlaybackWriter.stream(speech, to: session.process.playbackPath)
            defer { writer.close() }
            _ = try client.waitForEvent(EventName.playStarted, timeout: 3)
            reader.read(for: 0.4)
            try client.send(CommandName.testSetAudioDevices, ["input": testMicrophone, "output": micLessHeadphones])
                .unwrap()
            let heardAtTheSwitch = reader.data.count
            reader.read(for: 0.2)
            #expect(reader.data.count - heardAtTheSwitch > Int(0.15 * Double(captureBytesPerSecond)))
            let changed = try client.waitForEvent(EventName.audioDevicesChanged, timeout: 2)
            #expect(changed.data["output"]?["id"] == "wireless-headphones")
            #expect(changed.data["input"]?["id"] == "test-microphone")
            let finished = try client.waitForEvent(EventName.playFinished, timeout: 4)
            #expect(abs((finished.data["playedMs"]?.doubleValue ?? 0) - 1_500) < 30)
            try expectWholeCapture(reader, seconds: 2.5, session: session)
            let devices = try client.send(CommandName.audioDevices).unwrap()
            #expect(devices["input"]?["name"] == "Test Microphone")
            #expect(devices["output"]?["name"] == "Wireless Headphones")
        }
    }

    @Test func aHeadsetWithAMicrophoneTakesBothSidesWhenMacOSMakesItBothDefaults() throws {
        try withHelper("bothsides", files: toneFile(seconds: 2)) { session throws in
            let client = session.client
            let reader = try CaptureReader(path: session.process.capturePath)
            defer { reader.close() }
            usleep(50_000)
            try client.send(CommandName.captureStart).unwrap()
            let speech = SineTone(frequency: toneFrequency, amplitude: toneAmplitude).samples(
                seconds: 1.2, sampleRate: 16_000)
            let writer = try PlaybackWriter.stream(speech, to: session.process.playbackPath)
            defer { writer.close() }
            _ = try client.waitForEvent(EventName.playStarted, timeout: 3)
            reader.read(for: 0.3)
            let headsetOutput: JSONValue = ["id": "headset-1-out", "name": "Office Headset", "transport": "bluetooth"]
            try client.send(CommandName.testSetAudioDevices, ["input": headset, "output": headsetOutput]).unwrap()
            let changed = try client.waitForEvent(EventName.audioDevicesChanged, timeout: 2)
            #expect(changed.data["input"]?["id"] == "headset-1")
            #expect(changed.data["output"]?["id"] == "headset-1-out")
            let finished = try client.waitForEvent(EventName.playFinished, timeout: 4)
            #expect(abs((finished.data["playedMs"]?.doubleValue ?? 0) - 1_200) < 30)
            try expectWholeCapture(reader, seconds: 2, session: session)
        }
    }
}

private let usbMicrophone: JSONValue = ["id": "usb-mic", "name": "Desk Microphone", "transport": "usb"]

private func rebuilds(_ client: HelperClient) throws -> Int? {
    try client.send(CommandName.captureStatus).unwrap()["engineRebuilds"]?.intValue
}

private func inputIs(_ id: String) -> (ControlEvent) -> Bool {
    { $0.data["input"]?["id"]?.stringValue == id }
}

private func outputIs(_ id: String) -> (ControlEvent) -> Bool {
    { $0.data["output"]?["id"]?.stringValue == id }
}

@Suite(.serialized) struct TheAssistantCanPinItsOwnAudioDevices {
    @Test func theDevicesAreListedAndAListChangeIsAnnouncedEvenWhenNothingMoves() throws {
        try withHelper("devicelists") { session throws in
            let client = session.client
            let initial = try client.send(CommandName.audioDevices).unwrap()
            #expect(initial["inputs"]?.arrayValue?.compactMap { $0["id"]?.stringValue } == ["test-microphone"])
            #expect(initial["outputs"]?.arrayValue?.compactMap { $0["id"]?.stringValue } == ["test-speakers"])
            #expect(initial["preferredInput"] == .null)
            try client.send(
                CommandName.testSetAudioDevices,
                ["input": testMicrophone, "output": speakers, "inputs": [usbMicrophone], "outputs": [headphones]]
            ).unwrap()
            let changed = try client.waitForEvent(EventName.audioDevicesChanged, timeout: 2)
            #expect(changed.data["input"]?["id"] == "test-microphone")
            #expect(
                changed.data["inputs"]?.arrayValue?.compactMap { $0["id"]?.stringValue } == [
                    "test-microphone", "usb-mic",
                ])
            #expect(
                changed.data["outputs"]?.arrayValue?.compactMap { $0["id"]?.stringValue } == [
                    "test-speakers", "headphones-1",
                ])
        }
    }

    @Test func aPinnedInputIsUsedWhenPresentAndANewMacOSDefaultNoLongerMovesTheCapture() throws {
        try withHelper("pininput", files: toneFile(seconds: 2.5)) { session throws in
            let client = session.client
            try client.send(
                CommandName.testSetAudioDevices,
                ["input": testMicrophone, "output": speakers, "inputs": [usbMicrophone]]
            ).unwrap()
            _ = try client.waitForEvent(EventName.audioDevicesChanged, timeout: 2)
            let reader = try CaptureReader(path: session.process.capturePath)
            defer { reader.close() }
            usleep(50_000)
            try client.send(CommandName.captureStart).unwrap()
            reader.read(for: 0.3)
            let chosen = try client.send(CommandName.audioSetPreferredDevices, ["input": "usb-mic"]).unwrap()
            #expect(chosen["preferredInput"] == "usb-mic")
            #expect(chosen["preferredOutput"] == .null)
            _ = try client.waitForEvent(EventName.audioDevicesChanged, timeout: 2, matching: inputIs("usb-mic"))
            let rebuildsOnThePinnedDevice = try rebuilds(client)
            try client.send(
                CommandName.testSetAudioDevices,
                ["input": headset, "output": speakers, "inputs": [testMicrophone, usbMicrophone]]
            ).unwrap()
            let listed = try client.waitForEvent(EventName.audioDevicesChanged, timeout: 2) {
                $0.data["inputs"]?.arrayValue?.count == 3
            }
            #expect(listed.data["input"]?["id"] == "usb-mic")
            reader.read(for: 0.4)
            #expect(try rebuilds(client) == rebuildsOnThePinnedDevice)
            #expect(try client.send(CommandName.audioDevices).unwrap()["input"]?["id"] == "usb-mic")
            try expectWholeCapture(reader, seconds: 2.5, session: session)
        }
    }

    @Test func aPinnedInputThatDisappearsFallsBackToTheDefaultAndIsTakenAgainWhenItReturns() throws {
        try withHelper("pinreturns", files: toneFile(seconds: 2.5)) { session throws in
            let client = session.client
            try client.send(
                CommandName.testSetAudioDevices,
                ["input": testMicrophone, "output": speakers, "inputs": [usbMicrophone]]
            ).unwrap()
            try client.send(CommandName.audioSetPreferredDevices, ["input": "usb-mic", "output": .null]).unwrap()
            _ = try client.waitForEvent(EventName.audioDevicesChanged, timeout: 2, matching: inputIs("usb-mic"))
            let reader = try CaptureReader(path: session.process.capturePath)
            defer { reader.close() }
            usleep(50_000)
            let started = try client.send(CommandName.captureStart).unwrap()
            #expect(started["firstAudio"]?["input"]?["id"] == "usb-mic")
            reader.read(for: 0.4)
            try client.send(CommandName.testSetAudioDevices, ["input": testMicrophone, "output": speakers]).unwrap()
            let fallback = try client.waitForEvent(
                EventName.audioDevicesChanged, timeout: 2, matching: inputIs("test-microphone"))
            #expect(fallback.data["preferredInput"] == "usb-mic")
            #expect(try client.send(CommandName.captureStatus).unwrap()["capturing"] == true)
            reader.read(for: 0.4)
            try client.send(
                CommandName.testSetAudioDevices,
                ["input": testMicrophone, "output": speakers, "inputs": [usbMicrophone]]
            ).unwrap()
            _ = try client.waitForEvent(EventName.audioDevicesChanged, timeout: 2, matching: inputIs("usb-mic"))
            try expectWholeCapture(reader, seconds: 2.5, session: session)
        }
    }

    @Test func aPinnedOutputTakesTheSpeechWhileTheInputKeepsFollowingTheDefault() throws {
        try withHelper("pinoutput") { session throws in
            let client = session.client
            try client.send(
                CommandName.testSetAudioDevices,
                ["input": testMicrophone, "output": speakers, "outputs": [headphones, micLessHeadphones]]
            ).unwrap()
            let tone = SineTone(frequency: toneFrequency, amplitude: toneAmplitude).samples(
                seconds: 1.5, sampleRate: 16_000)
            let writer = try PlaybackWriter.stream(tone, to: session.process.playbackPath)
            defer { writer.close() }
            _ = try client.waitForEvent(EventName.playStarted, timeout: 3)
            usleep(300_000)
            try client.send(CommandName.audioSetPreferredDevices, ["output": "headphones-1"]).unwrap()
            let pinned = try client.waitForEvent(
                EventName.audioDevicesChanged, timeout: 2, matching: outputIs("headphones-1"))
            #expect(pinned.data["input"]?["id"] == "test-microphone")
            try client.send(
                CommandName.testSetAudioDevices,
                ["input": builtInMicrophone, "output": micLessHeadphones, "outputs": [speakers, headphones]]
            ).unwrap()
            let moved = try client.waitForEvent(
                EventName.audioDevicesChanged, timeout: 2, matching: inputIs("built-in-mic"))
            #expect(moved.data["output"]?["id"] == "headphones-1")
            let finished = try client.waitForEvent(EventName.playFinished, timeout: 4)
            #expect(abs((finished.data["playedMs"]?.doubleValue ?? 0) - 1_500) < 30)
        }
    }

    @Test func automaticGoesBackToFollowingTheMacOSDefault() throws {
        try withHelper("pinautomatic", files: toneFile(seconds: 2.5)) { session throws in
            let client = session.client
            try client.send(
                CommandName.testSetAudioDevices,
                ["input": testMicrophone, "output": speakers, "inputs": [usbMicrophone]]
            ).unwrap()
            try client.send(CommandName.audioSetPreferredDevices, ["input": "usb-mic"]).unwrap()
            _ = try client.waitForEvent(EventName.audioDevicesChanged, timeout: 2, matching: inputIs("usb-mic"))
            let reader = try CaptureReader(path: session.process.capturePath)
            defer { reader.close() }
            usleep(50_000)
            try client.send(CommandName.captureStart).unwrap()
            reader.read(for: 0.3)
            let automatic = try client.send(CommandName.audioSetPreferredDevices, ["input": .null]).unwrap()
            #expect(automatic["preferredInput"] == .null)
            _ = try client.waitForEvent(EventName.audioDevicesChanged, timeout: 2, matching: inputIs("test-microphone"))
            reader.read(for: 0.3)
            try client.send(
                CommandName.testSetAudioDevices, ["input": headset, "output": speakers, "inputs": [usbMicrophone]]
            ).unwrap()
            _ = try client.waitForEvent(EventName.audioDevicesChanged, timeout: 2, matching: inputIs("headset-1"))
            try expectWholeCapture(reader, seconds: 2.5, session: session)
        }
    }

    @Test func aBadPreferenceIsRefusedAndAnUnknownDeviceIsKeptWhileTheDefaultIsUsed() throws {
        try withHelper("badpreference") { session throws in
            let client = session.client
            #expect(code(try client.send(CommandName.audioSetPreferredDevices, ["input": 5])) == ErrorCode.invalidParam)
            #expect(
                code(try client.send(CommandName.audioSetPreferredDevices, ["output": ""])) == ErrorCode.invalidParam)
            #expect(
                code(try client.send(CommandName.testSetAudioDevices, ["inputs": "usb-mic"])) == ErrorCode.invalidParam)
            let unknown = try client.send(CommandName.audioSetPreferredDevices, ["input": "gone-mic"]).unwrap()
            #expect(unknown["preferredInput"] == "gone-mic")
            #expect(unknown["input"]?["id"] == "test-microphone")
        }
    }
}
