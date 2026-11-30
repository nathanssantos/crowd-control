import Foundation
import HelperClient
import HelperProtocol
import Testing

private let headset: JSONValue = ["id": "headset-1", "name": "Office Headset", "transport": "bluetooth"]
private let builtInMicrophone: JSONValue = [
    "id": "built-in-mic", "name": "Built-in Microphone", "transport": "builtIn",
]
private let captureSeconds = 2.0
private let captureBytesPerSecond = 32_000.0

private func toneFile(_ directory: URL) throws -> [String] {
    let tone = SineTone(frequency: 440, amplitude: 0.5).samples(seconds: captureSeconds, sampleRate: 48_000)
    return [
        "--capture-file",
        try writeWAV(WAVAudio(sampleRate: 48_000, channels: 1, interleavedSamples: tone), into: directory),
    ]
}

private func secondsSince(_ start: Date) -> Double { Date().timeIntervalSince(start) }

private func useDevices(_ client: HelperClient, input: JSONValue, start: [String: JSONValue]) throws {
    var params: [String: JSONValue] = ["input": input, "output": headset]
    params.merge(start) { _, new in new }
    try client.send(CommandName.testSetAudioDevices, params).unwrap()
    _ = try client.waitForEvent(EventName.audioDevicesChanged, timeout: 2)
}

private func expectWholeCapture(_ reader: CaptureReader, session: Session) throws {
    let expectedBytes = Int(captureSeconds * captureBytesPerSecond)
    reader.read(for: captureSeconds + 3) { $0.count >= expectedBytes - 1_600 }
    _ = try session.client.waitForEvent(EventName.captureStopped, timeout: 3)
    #expect(abs(reader.data.count - expectedBytes) < 1_600)
}

@Suite(.serialized) struct CaptureStartWaitsForTheMicrophone {
    @Test func aBluetoothHeadsetWhoseMicrophoneTakesOneAndAHalfSecondsStillStarts() throws {
        try withHelper("slowheadset", files: toneFile) { session throws in
            let client = session.client
            try useDevices(client, input: headset, start: ["inputFirstAudioAfterMs": 1_500])
            let reader = try CaptureReader(path: session.process.capturePath)
            defer { reader.close() }
            usleep(50_000)
            let asked = Date()
            let started = try client.send(CommandName.captureStart, timeout: 8).unwrap()
            #expect(secondsSince(asked) >= 1.5)
            let firstAudio = try #require(started["firstAudio"])
            let afterMs = try #require(firstAudio["afterMs"]?.doubleValue)
            #expect(afterMs >= 1_500 && afterMs < 2_500)
            #expect(firstAudio["input"]?["transport"] == "bluetooth")
            #expect(firstAudio["engineRestarts"] == 0)
            #expect(firstAudio["attempts"] == 1)
            let event = try client.waitForEvent(EventName.captureStarted, timeout: 1)
            #expect(event.data["firstAudio"]?["input"]?["name"] == "Office Headset")
            try expectWholeCapture(reader, session: session)
        }
    }

    @Test func aBuiltInMicrophoneThatNeverDeliversAudioStillFailsFastAndSaysWhich() throws {
        try withHelper("silentmic", files: toneFile) { session throws in
            let client = session.client
            try useDevices(client, input: builtInMicrophone, start: ["inputSilent": true])
            let asked = Date()
            let reply = try client.send(CommandName.captureStart, timeout: 8)
            #expect(secondsSince(asked) < 1.5)
            #expect(reply.failure?.code == ErrorCode.captureFailed)
            #expect(
                reply.failure?.message
                    == "The microphone (Built-in Microphone, builtIn) started but delivered no audio in 0.8 s.")
            #expect(try client.send(CommandName.captureStatus).unwrap()["capturing"] == false)
        }
    }

    @Test func aHeadsetThatSwitchesToItsCallProfileDuringTheStartStartsWithoutARebuild() throws {
        try withHelper("profileswitch", files: toneFile) { session throws in
            let client = session.client
            try useDevices(
                client, input: headset, start: ["inputFirstAudioAfterMs": 1_500, "inputProfileSwitchAfterMs": 300])
            let rebuildsBefore = try client.send(CommandName.captureStatus).unwrap()["engineRebuilds"]
            let reader = try CaptureReader(path: session.process.capturePath)
            defer { reader.close() }
            usleep(50_000)
            let started = try client.send(CommandName.captureStart, timeout: 8).unwrap()
            #expect(started["firstAudio"]?["engineRestarts"] == 1)
            reader.read(for: 1)
            let status = try client.send(CommandName.captureStatus).unwrap()
            #expect(status["capturing"] == true)
            #expect(status["engineRebuilds"] == rebuildsBefore)
            try expectWholeCapture(reader, session: session)
        }
    }

    @Test func aStopWhileTheMicrophoneIsStillSilentEndsTheStartWithoutACapture() throws {
        try withHelper("stopwhilestarting", files: toneFile) { session throws in
            let client = session.client
            try useDevices(client, input: headset, start: ["inputFirstAudioAfterMs": 1_500])
            let startId: JSONValue = "start-while-silent"
            let request = ControlRequest(id: startId, command: CommandName.captureStart, params: [:])
            let line = try #require(String(bytes: request.line, encoding: .utf8))
            try client.sendRawLine(line.trimmingCharacters(in: .newlines))
            usleep(300_000)
            let stopped = try client.send(CommandName.captureStop).unwrap()
            #expect(stopped["wasCapturing"] == true)
            let start = try client.waitForReply(id: startId, timeout: 8)
            #expect(start.failure?.message == "The capture stopped before the microphone delivered audio.")
            #expect(try client.send(CommandName.captureStatus).unwrap()["capturing"] == false)
        }
    }

    @Test func simulatedStartTimesOutsideAMinuteAreRefused() throws {
        try withHelper("badstart") { session throws in
            let reply = try session.client.send(CommandName.testSetAudioDevices, ["inputFirstAudioAfterMs": 60_001])
            #expect(reply.failure?.code == ErrorCode.invalidParam)
            let switching = try session.client.send(CommandName.testSetAudioDevices, ["inputProfileSwitchAfterMs": -1])
            #expect(switching.failure?.code == ErrorCode.invalidParam)
        }
    }
}
