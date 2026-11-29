import Foundation
import HelperClient
import HelperProtocol
import Testing

private func code(_ reply: ControlReply) -> String? { reply.failure?.code }

private let steadyReadingRatio = 0.01
private let longestSettleSeconds = BandAnalyzer.longestBurstSeconds * 2

private func waitForSteadyOutput(_ client: HelperClient) {
    client.discardEvents()
    let deadline = Date().addingTimeInterval(longestSettleSeconds)
    var previous: Double?
    while Date() < deadline {
        guard let reading = (try? client.waitForEvent(EventName.levels, timeout: 1))?.data["output"]?.doubleValue else {
            return
        }
        if let previous, previous > 0, abs(reading / previous - 1) < steadyReadingRatio { return }
        previous = reading
    }
}

private func steadyOutputLevel(_ client: HelperClient, seconds: Double) -> Double {
    waitForSteadyOutput(client)
    return meanOutputLevel(client, seconds: seconds)
}

extension HelperOverTheSockets {
    @Test func aWAVFedAsTheMicrophoneArrivesAsSixteenKilohertzMonoWithLevels() throws {
        let tone = SineTone(frequency: 440, amplitude: 0.5).samples(seconds: 1, sampleRate: 48_000, channels: 2)
        try withHelper(
            "capture",
            files: {
                [
                    "--capture-file",
                    try writeWAV(WAVAudio(sampleRate: 48_000, channels: 2, interleavedSamples: tone), into: $0),
                ]
            }
        ) { session throws in
            let reader = try CaptureReader(path: session.process.capturePath)
            defer { reader.close() }
            usleep(50_000)
            let started = try session.client.send(CommandName.captureStart).unwrap()
            #expect(started["source"] == "file")
            #expect(started["format"]?["sampleRate"]?.intValue == 16_000)
            _ = try session.client.waitForEvent(EventName.captureStarted, timeout: 2)
            usleep(300_000)
            let status = try session.client.send(CommandName.captureStatus).unwrap()
            #expect(status["capturing"] == true)
            #expect(status["captureClients"]?.intValue == 1)
            #expect(status["heldByThisProcess"] == false)
            reader.read(for: 3) { $0.count >= 31_000 }
            let stopped = try session.client.waitForEvent(EventName.captureStopped, timeout: 3)
            #expect(stopped.data["reason"] == "sourceEnded")
            reader.read(for: 0.2)
            #expect(abs(reader.data.count - 32_000) < 1_600)
            let level = PCM.rootMeanSquare(PCM.floats(fromInt16LittleEndian: reader.data))
            #expect(abs(level - 0.5 / 2.0.squareRoot()) < 0.05)
            let inputLevels = session.client.events(named: EventName.levels).compactMap {
                $0.data["input"]?.doubleValue
            }
            #expect(inputLevels.count >= 20 && inputLevels.count <= 45)
            #expect(inputLevels.contains { $0 > 0.2 })
            #expect(try session.client.send(CommandName.captureStatus).unwrap()["capturing"] == false)
        }
    }

    @Test func captureStopReleasesTheSourceAndASecondStartIsRefused() throws {
        let long = SineTone(frequency: 300, amplitude: 0.3).samples(seconds: 5, sampleRate: 16_000)
        try withHelper(
            "capstop",
            files: {
                [
                    "--capture-file",
                    try writeWAV(WAVAudio(sampleRate: 16_000, channels: 1, interleavedSamples: long), into: $0),
                ]
            }
        ) { session throws in
            try session.client.send(CommandName.captureStart).unwrap()
            #expect(code(try session.client.send(CommandName.captureStart)) == ErrorCode.captureAlreadyRunning)
            let stop = try session.client.send(CommandName.captureStop).unwrap()
            #expect(stop["wasCapturing"] == true)
            #expect(stop["released"] == true)
            #expect(stop["heldByThisProcess"] == false)
            #expect(try session.client.waitForEvent(EventName.captureStopped, timeout: 2).data["reason"] == "command")
            #expect(try session.client.send(CommandName.captureStatus).unwrap()["capturing"] == false)
            #expect(try session.client.send(CommandName.captureStop).unwrap()["wasCapturing"] == false)
        }
    }

    @Test func testModeWithoutACaptureFileSaysThereIsNoSource() throws {
        try withHelper("nosource") { session throws in
            #expect(code(try session.client.send(CommandName.captureStart)) == ErrorCode.captureNoSource)
        }
    }

    @Test func voiceProcessingIsASwitchThatTheNextCaptureCarries() throws {
        try withHelper("voiceproc") { session throws in
            let reply = try session.client.send(
                CommandName.captureSetVoiceProcessing, ["voiceProcessing": true, "otherAudioDuckingLevel": "mid"]
            ).unwrap()
            #expect(reply["voiceProcessing"]?["enabled"] == true)
            #expect(reply["voiceProcessing"]?["otherAudioDucking"]?["level"] == "mid")
            #expect(reply["appliedToRunningCapture"] == false)
            #expect(
                code(try session.client.send(CommandName.captureSetVoiceProcessing, ["otherAudioDuckingLevel": "loud"]))
                    == ErrorCode.invalidParam)
            let status = try session.client.send(CommandName.captureStatus).unwrap()
            #expect(status["voiceProcessing"]?["enabled"] == true)
        }
    }

    @Test func aPlaybackStreamIsRenderedAndReportsStartAndFinish() throws {
        try withHelper("playback", files: { ["--playback-sink", $0.appendingPathComponent("out.wav").path] }) {
            session throws in
            let tone = SineTone(frequency: 440, amplitude: 0.5).samples(seconds: 0.5, sampleRate: 16_000)
            let writer = try PlaybackWriter.stream(tone, to: session.process.playbackPath)
            defer { writer.close() }
            _ = try session.client.waitForEvent(EventName.playStarted, timeout: 3)
            #expect(try session.client.send(CommandName.playStatus).unwrap()["playing"] == true)
            _ = try session.client.waitForEvent(EventName.playFinished, timeout: 3)
            let outputLevels = session.client.events(named: EventName.levels).compactMap {
                $0.data["output"]?.doubleValue
            }
            #expect(outputLevels.contains { $0 > 0.2 })
            let rendered = try WAVAudio.parse(Data(contentsOf: session.directory.appendingPathComponent("out.wav")))
            let loudFrames = rendered.interleavedSamples.filter { abs($0) > 0.3 }.count
            #expect(loudFrames > Int(0.2 * 48_000))
            #expect(try session.client.send(CommandName.playStatus).unwrap()["playing"] == false)
        }
    }

    @Test func playStopSilencesWithinTheTargetAndClosesTheStream() throws {
        try withHelper("playstop") { session throws in
            let idle = try session.client.send(CommandName.playStop).unwrap()
            #expect(idle["wasPlaying"] == false)
            let tone = SineTone(frequency: 440, amplitude: 0.5).samples(seconds: 3, sampleRate: 16_000)
            let writer = try PlaybackWriter.stream(tone, to: session.process.playbackPath, closeWhenDone: false)
            defer { writer.close() }
            _ = try session.client.waitForEvent(EventName.playStarted, timeout: 3)
            usleep(300_000)
            let stop = try session.client.send(CommandName.playStop).unwrap()
            #expect(stop["wasPlaying"] == true)
            #expect(stop["droppedStream"] == true)
            #expect(stop["method"] == "observedRenderedSilence")
            let silenced = try #require(stop["silencedAfterMs"]?.doubleValue)
            #expect(silenced < 300)
            _ = try session.client.waitForEvent(EventName.playStopped, timeout: 1)
            #expect(writer.read(timeout: 1) == nil)
            #expect(try session.client.send(CommandName.playStatus).unwrap()["playing"] == false)
            #expect(session.client.events(named: EventName.playFinished).isEmpty)
        }
    }

    @Test func duckLowersTheOutputAtOnceAndUnduckRestoresIt() throws {
        try withHelper("duck") { session throws in
            let tone = SineTone(frequency: 440, amplitude: 0.5).samples(seconds: 6, sampleRate: 16_000)
            let writer = try PlaybackWriter.stream(tone, to: session.process.playbackPath, closeWhenDone: false)
            defer { writer.close() }
            _ = try session.client.waitForEvent(EventName.playStarted, timeout: 3)
            usleep(200_000)
            let full = steadyOutputLevel(session.client, seconds: 0.4)
            let ducked = try session.client.send(CommandName.playDuck, ["level": 0.25]).unwrap()
            #expect(ducked["volume"]?.doubleValue == 0.25)
            #expect(ducked["ducked"] == true)
            usleep(60_000)
            let low = steadyOutputLevel(session.client, seconds: 0.4)
            #expect(try session.client.send(CommandName.playUnduck).unwrap()["ducked"] == false)
            usleep(60_000)
            let restored = steadyOutputLevel(session.client, seconds: 0.4)
            #expect(full > 0.3)
            #expect(abs(low / full - 0.25) < 0.05)
            #expect(abs(restored / full - 1) < 0.1)
            #expect(code(try session.client.send(CommandName.playDuck, ["level": 2])) == ErrorCode.invalidParam)
            try session.client.send(CommandName.playStop).unwrap()
        }
    }

    @Test func aSecondPlaybackConnectionIsClosedWhileTheFirstIsOpen() throws {
        try withHelper("busy") { session throws in
            let tone = SineTone(frequency: 440, amplitude: 0.5).samples(seconds: 2, sampleRate: 16_000)
            let first = try PlaybackWriter.stream(tone, to: session.process.playbackPath, closeWhenDone: false)
            defer { first.close() }
            _ = try session.client.waitForEvent(EventName.playStarted, timeout: 3)
            let second = try UnixStreamSocket(path: session.process.playbackPath)
            defer { second.close() }
            #expect(second.read(timeout: 1) == nil)
            #expect(try session.client.waitForEvent(EventName.playRefused, timeout: 1).data["reason"] == "busy")
            #expect(try session.client.send(CommandName.playStatus).unwrap()["streamOpen"] == true)
        }
    }

    @Test func aTwentyFourKilohertzStreamKeepsTheBandAboveEightKilohertz() throws {
        try withHelper("rate24", files: { ["--playback-sink", $0.appendingPathComponent("out.wav").path] }) {
            session throws in
            let high = SineTone(frequency: 10_000, amplitude: 0.5).samples(seconds: 0.6, sampleRate: 24_000)
            let writer = try PlaybackWriter.stream(
                high, to: session.process.playbackPath, header: PlaybackHeader(sampleRate: 24_000, speech: "high-band"))
            defer { writer.close() }
            let started = try session.client.waitForEvent(EventName.playStarted, timeout: 3)
            #expect(started.data["speech"] == "high-band")
            #expect(started.data["sampleRate"]?.intValue == 24_000)
            let finished = try session.client.waitForEvent(EventName.playFinished, timeout: 3)
            #expect(finished.data["speech"] == "high-band")
            let rendered = try WAVAudio.parse(Data(contentsOf: session.directory.appendingPathComponent("out.wav")))
            let start = try #require(started.data["offlineSinkFrame"]?.intValue)
            let window = rendered.interleavedSamples[(start + 4_800)..<(start + 19_200)]
            #expect(abs(Goertzel.amplitude(of: 10_000, in: window, sampleRate: 48_000) - 0.5) < 0.05)
        }
    }

    @Test func aRawStreamWithoutHeaderStaysSixteenKilohertz() throws {
        try withHelper("rate16", files: { ["--playback-sink", $0.appendingPathComponent("out.wav").path] }) {
            session throws in
            let tone = SineTone(frequency: 6_000, amplitude: 0.5).samples(seconds: 0.6, sampleRate: 16_000)
            let writer = try PlaybackWriter.stream(tone, to: session.process.playbackPath)
            defer { writer.close() }
            let started = try session.client.waitForEvent(EventName.playStarted, timeout: 3)
            #expect(started.data["sampleRate"]?.intValue == 16_000)
            #expect(started.data["speech"]?.stringValue?.hasPrefix("s") == true)
            let finished = try session.client.waitForEvent(EventName.playFinished, timeout: 3)
            #expect(abs((finished.data["playedMs"]?.doubleValue ?? 0) - 600) < 5)
            let rendered = try WAVAudio.parse(Data(contentsOf: session.directory.appendingPathComponent("out.wav")))
            let start = try #require(started.data["offlineSinkFrame"]?.intValue)
            let window = rendered.interleavedSamples[(start + 4_800)..<(start + 19_200)]
            #expect(abs(Goertzel.amplitude(of: 6_000, in: window, sampleRate: 48_000) - 0.5) < 0.05)
        }
    }

    @Test func anInvalidHeaderClosesTheStreamAndSaysWhy() throws {
        try withHelper("badheader") { session throws in
            let socket = try UnixStreamSocket(path: session.process.playbackPath)
            defer { socket.close() }
            try socket.write(Data("CCPCM/1 rate=44100\n".utf8))
            #expect(
                try session.client.waitForEvent(EventName.playRefused, timeout: 2).data["reason"] == "invalidHeader")
            #expect(socket.read(timeout: 1) == nil)
            #expect(session.client.events(named: EventName.playStarted).isEmpty)
        }
    }

    @Test func aTestCanSwapTheCaptureFileBetweenCaptures() throws {
        let first = SineTone(frequency: 300, amplitude: 0.3).samples(seconds: 0.3, sampleRate: 16_000)
        try withHelper(
            "swapfile",
            files: {
                [
                    "--capture-file",
                    try writeWAV(WAVAudio(sampleRate: 16_000, channels: 1, interleavedSamples: first), into: $0),
                ]
            }
        ) { session throws in
            let second = try writeWAV(
                WAVAudio(
                    sampleRate: 16_000, channels: 1,
                    interleavedSamples: SineTone(frequency: 300, amplitude: 0.3).samples(
                        seconds: 1.0, sampleRate: 16_000)),
                into: session.directory, name: "second.wav")
            #expect(
                try session.client.send(CommandName.testSetCaptureFile, ["path": .string(second)]).unwrap()[
                    "captureFile"]?.stringValue == second)
            let reader = try CaptureReader(path: session.process.capturePath)
            defer { reader.close() }
            usleep(50_000)
            try session.client.send(CommandName.captureStart).unwrap()
            #expect(
                code(try session.client.send(CommandName.testSetCaptureFile, ["path": .string(second)]))
                    == ErrorCode.captureAlreadyRunning)
            let third = try writeWAV(
                WAVAudio(
                    sampleRate: 16_000, channels: 1,
                    interleavedSamples: SineTone(frequency: 300, amplitude: 0.3).samples(
                        seconds: 0.5, sampleRate: 16_000)),
                into: session.directory, name: "third.wav")
            try session.client.send(CommandName.testSetCaptureFile, ["path": .string(third), "atNextStart": true])
                .unwrap()
            _ = try session.client.waitForEvent(EventName.captureStopped, timeout: 3)
            reader.read(for: 0.2)
            #expect(abs(reader.data.count - 32_000) < 1_600)
            try session.client.send(CommandName.captureStart).unwrap()
            _ = try session.client.waitForEvent(EventName.captureStopped, timeout: 3)
            reader.read(for: 0.2)
            #expect(abs(reader.data.count - 48_000) < 1_600)
            #expect(
                code(try session.client.send(CommandName.testSetCaptureFile, ["path": "/nonexistent.wav"]))
                    == ErrorCode.invalidParam)
        }
    }

    @Test func liveModeRefusesToSwapTheCaptureFile() throws {
        try withHelper("liveswap", testMode: false) { session throws in
            #expect(
                code(try session.client.send(CommandName.testSetCaptureFile, ["path": "/etc/hosts"]))
                    == ErrorCode.testModeOnly)
        }
    }
}
