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

private func expectWholeCapture(_ reader: CaptureReader, seconds: Double, session: Session) throws {
    let expectedBytes = Int(seconds * Double(captureBytesPerSecond))
    reader.read(for: seconds + 3) { $0.count >= expectedBytes - 1_600 }
    let stopped = try session.client.waitForEvent(EventName.captureStopped, timeout: 3)
    #expect(stopped.data["reason"] == "sourceEnded")
    reader.read(for: 0.2)
    #expect(abs(reader.data.count - expectedBytes) < 1_600)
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
