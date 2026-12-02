import Foundation
import HelperClient
import HelperProtocol
import Testing

private let packageRoot = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    .deletingLastPathComponent()
private let helperBinary = HelperProcess.locateBinary(packageRoot: packageRoot)

private let commandsCoveredHere: Set<String> = [
    CommandName.hello, CommandName.quit,
    CommandName.captureStart, CommandName.captureStop, CommandName.captureStatus, CommandName.captureSetVoiceProcessing,
    CommandName.playStop, CommandName.playDuck, CommandName.playUnduck, CommandName.playStatus,
    CommandName.playSetVolume,
    CommandName.playTone, CommandName.urlOpen,
    CommandName.testSetCaptureFile, CommandName.audioDevices, CommandName.audioSetPreferredDevices,
    CommandName.testSetAudioDevices,
    CommandName.windowShow, CommandName.windowHide, CommandName.windowSetFrame, CommandName.windowSetMode,
    CommandName.windowSetInteractive, CommandName.windowPerform, CommandName.windowSetMenu, CommandName.windowState,
    CommandName.windowReplayDrag, CommandName.windowSetGlass,
    CommandName.testMenuSelect, CommandName.testWindowScript, CommandName.windowInspect, CommandName.testWindowPointer,
    CommandName.testWindowKey, CommandName.testWindowResignKey, CommandName.windowFollowPerson,
    CommandName.testWindowReopen,
    CommandName.micUsers, CommandName.hotkeySet, CommandName.hotkeyClear, CommandName.testInjectHotkey,
    CommandName.appOpen, CommandName.appActivate, CommandName.appFrontmost,
    CommandName.windowList, CommandName.windowFocus, CommandName.notificationShow,
    CommandName.permissionsStatus, CommandName.permissionsRequest,
]

struct Session {
    let process: HelperProcess
    let client: HelperClient

    var directory: URL { process.dataDirectory }
}

func withHelper(
    _ label: String,
    testMode: Bool = true,
    files: (URL) throws -> [String] = { _ in [] },
    _ body: (Session) throws -> Void
) throws {
    let directory = HelperProcess.temporaryDataDirectory(label: label)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let arguments = (testMode ? ["--test-mode"] : []) + (try files(directory))
    let process = HelperProcess(binary: helperBinary, dataDirectory: directory, extraArguments: arguments)
    try process.start()
    defer {
        process.stop()
        process.removeDataDirectory()
    }
    let client = try process.connect()
    defer { client.close() }
    try body(Session(process: process, client: client))
}

func writeWAV(_ audio: WAVAudio, into directory: URL, name: String = "input.wav") throws -> String {
    let url = directory.appendingPathComponent(name)
    try audio.encodedInt16().write(to: url)
    return url.path
}

private func code(_ reply: ControlReply) -> String? { reply.failure?.code }

private let offlineRenderQuantumNanoseconds = 10_000_000.0
private let offlineRenderTickNanoseconds = 5_000_000.0
private let schedulingMarginNanoseconds = 5_000_000.0
private let offlineRenderLagNanoseconds =
    offlineRenderQuantumNanoseconds + offlineRenderTickNanoseconds + schedulingMarginNanoseconds

func meanOutputLevel(_ client: HelperClient, seconds: Double) -> Double {
    client.discardEvents()
    usleep(useconds_t(seconds * 1_000_000))
    let values = client.events(named: EventName.levels).compactMap { $0.data["output"]?.doubleValue }
    return values.isEmpty ? 0 : values.reduce(0, +) / Double(values.count)
}

@Suite(.serialized) struct HelperOverTheSockets {
    @Test func everyCatalogCommandIsExercisedBySomeTestHere() {
        #expect(Set(CommandCatalog.all.map(\.name)) == commandsCoveredHere)
    }

    @Test func helloNamesTheAppAndListsEveryCommandWithItsPermission() throws {
        try withHelper("hello") { session throws in
            let hello = try session.client.send(CommandName.hello).unwrap()
            #expect(hello["name"] == "Crowd Control")
            #expect(hello["protocolVersion"]?.intValue == ProtocolVersion.current)
            #expect(hello["mode"] == "test")
            #expect(hello["pid"]?.intValue == Int(session.process.process.processIdentifier))
            let names = hello["commands"]?.arrayValue?.compactMap { $0["name"]?.stringValue } ?? []
            #expect(names == CommandCatalog.all.map(\.name))
            #expect(hello["playbackSampleRates"] == [16_000, 24_000])
            for socket in ["control", "capture", "playback"] {
                let path = try #require(hello["sockets"]?[socket]?.stringValue)
                let mode = try FileManager.default.attributesOfItem(atPath: path)[.posixPermissions] as? Int
                #expect(mode == 0o600)
            }
        }
    }

    @Test func badLinesAndUnknownCommandsStillGetAnAnswer() throws {
        try withHelper("badlines") { session throws in
            try session.client.sendRawLine("not json")
            let invalid = try session.client.waitForReply(id: .null, timeout: 3)
            #expect(code(invalid) == ErrorCode.invalidJSON)
            #expect(code(try session.client.send("does.not.exist")) == ErrorCode.unknownCommand)
            #expect(code(try session.client.send(CommandName.windowFocus)) == ErrorCode.missingParam)
            #expect(code(try session.client.send(CommandName.playDuck, ["level": "half"])) == ErrorCode.invalidParam)
        }
    }

    @Test func theSpeechTimelineSaysWhenTheVoiceReachedAndLeftTheOutput() throws {
        try withHelper("timeline", files: { ["--playback-sink", $0.appendingPathComponent("out.wav").path] }) {
            session throws in
            let tone = SineTone(frequency: 440, amplitude: 0.5).samples(seconds: 0.5, sampleRate: 24_000)
            let openedAt = uptimeNanoseconds()
            let writer = try PlaybackWriter.stream(
                tone, to: session.process.playbackPath, header: PlaybackHeader(sampleRate: 24_000, speech: "t1"))
            defer { writer.close() }
            let started = try session.client.waitForEvent(EventName.playStarted, timeout: 3)
            let finished = try session.client.waitForEvent(EventName.playFinished, timeout: 3)
            let start = try #require(started.data["outputStartUptimeNs"]?.doubleValue)
            let end = try #require(finished.data["outputEndUptimeNs"]?.doubleValue)
            #expect(start >= Double(openedAt))
            #expect(start <= Double(started.receivedAtUptimeNanoseconds))
            #expect(abs((end - start) / 1e6 - 500) < 1)
            #expect(started.data["clock"] == "offlineRender")
            #expect(started.data["outputLatencyNs"]?.doubleValue == 0)
            #expect(started.data["audibleFromUptimeNs"]?.doubleValue == start)
            #expect(finished.data["audibleUntilUptimeNs"]?.doubleValue == end)
            let rendered = try WAVAudio.parse(Data(contentsOf: session.directory.appendingPathComponent("out.wav")))
            let startFrame = try #require(started.data["offlineSinkFrame"]?.intValue)
            let firstLoud = try #require(rendered.interleavedSamples.firstIndex { abs($0) > 0.01 })
            #expect(firstLoud >= startFrame)
            #expect(firstLoud - startFrame < 48)
        }
    }

    @Test func aStopEndsTheTimelineWhereTheSoundWasCut() throws {
        try withHelper("stoptimeline") { session throws in
            let tone = SineTone(frequency: 440, amplitude: 0.5).samples(seconds: 3, sampleRate: 16_000)
            let writer = try PlaybackWriter.stream(
                tone, to: session.process.playbackPath, header: PlaybackHeader(speech: "cut"), closeWhenDone: false)
            defer { writer.close() }
            let started = try session.client.waitForEvent(EventName.playStarted, timeout: 3)
            usleep(300_000)
            let sentAt = uptimeNanoseconds()
            let stop = try session.client.send(CommandName.playStop).unwrap()
            #expect(stop["speech"] == "cut")
            let end = try #require(stop["outputEndUptimeNs"]?.doubleValue)
            let start = try #require(started.data["outputStartUptimeNs"]?.doubleValue)
            #expect(end >= Double(sentAt) - offlineRenderLagNanoseconds)
            #expect(end <= Double(uptimeNanoseconds()))
            #expect(abs((stop["playedMs"]?.doubleValue ?? 0) - (end - start) / 1e6) < 1)
        }
    }

    @Test func theCaptureClockMapsEverySixteenKilohertzFrameToTheHelperClock() throws {
        let long = SineTone(frequency: 300, amplitude: 0.3).samples(seconds: 2.5, sampleRate: 48_000)
        try withHelper(
            "clock",
            files: {
                [
                    "--capture-file",
                    try writeWAV(WAVAudio(sampleRate: 48_000, channels: 1, interleavedSamples: long), into: $0),
                ]
            }
        ) { session throws in
            let started = try session.client.send(CommandName.captureStart).unwrap()
            let startedAt = try #require(started["startedAtUptimeNs"]?.doubleValue)
            _ = try session.client.waitForEvent(EventName.captureStopped, timeout: 5)
            let clocks = session.client.events(named: EventName.captureClock)
            #expect(clocks.count >= 3)
            let first = try #require(clocks.first)
            #expect(first.data["frame"]?.intValue == 0)
            #expect(first.data["sampleRate"]?.intValue == 16_000)
            #expect(abs((first.data["uptimeNs"]?.doubleValue ?? 0) - startedAt) < 1)
            for clock in clocks {
                let frame = Double(clock.data["frame"]?.intValue ?? -1)
                let uptime = clock.data["uptimeNs"]?.doubleValue ?? 0
                #expect(abs((uptime - startedAt) / 1e6 - frame / 16) < 1)
            }
        }
    }

    @Test func theSpeechVolumeScalesTheOutputTogetherWithTheDuck() throws {
        try withHelper("volume") { session throws in
            let tone = SineTone(frequency: 440, amplitude: 0.5).samples(seconds: 4, sampleRate: 16_000)
            let writer = try PlaybackWriter.stream(tone, to: session.process.playbackPath, closeWhenDone: false)
            defer { writer.close() }
            _ = try session.client.waitForEvent(EventName.playStarted, timeout: 3)
            usleep(200_000)
            let full = meanOutputLevel(session.client, seconds: 0.3)
            let half = try session.client.send(CommandName.playSetVolume, ["volume": 0.5]).unwrap()
            #expect(half["speechVolume"]?.doubleValue == 0.5)
            #expect(half["volume"]?.doubleValue == 1)
            usleep(60_000)
            let halved = meanOutputLevel(session.client, seconds: 0.3)
            try session.client.send(CommandName.playDuck, ["level": 0.5]).unwrap()
            usleep(60_000)
            let quartered = meanOutputLevel(session.client, seconds: 0.3)
            try session.client.send(CommandName.playUnduck).unwrap()
            usleep(60_000)
            let stillHalved = meanOutputLevel(session.client, seconds: 0.3)
            #expect(abs(halved / full - 0.5) < 0.05)
            #expect(abs(quartered / full - 0.25) < 0.05)
            #expect(abs(stillHalved / full - 0.5) < 0.05)
            #expect(code(try session.client.send(CommandName.playSetVolume, ["volume": 1.5])) == ErrorCode.invalidParam)
            #expect(code(try session.client.send(CommandName.playSetVolume)) == ErrorCode.missingParam)
            try session.client.send(CommandName.playStop).unwrap()
        }
    }

    @Test func theAsleepToneIsShortSoftAndAtTheSpeechVolume() throws {
        try withHelper("tone") { session throws in
            try session.client.send(CommandName.playSetVolume, ["volume": 0.5]).unwrap()
            let played = try session.client.send(CommandName.playTone, ["tone": "asleep"]).unwrap()
            #expect(played["speech"]?.stringValue == "tone-1")
            #expect(played["durationMs"]?.doubleValue == 240)
            let started = try session.client.waitForEvent(EventName.playStarted, timeout: 3)
            #expect(started.data["speech"]?.stringValue == "tone-1")
            let level = meanOutputLevel(session.client, seconds: 0.2)
            let finished = try session.client.waitForEvent(EventName.playFinished, timeout: 3)
            #expect(abs((finished.data["playedMs"]?.doubleValue ?? 0) - 240) < 2)
            #expect(level > 0.005 && level < 0.12 * 0.5)
            #expect(code(try session.client.send(CommandName.playTone, ["tone": "loud"])) == ErrorCode.invalidParam)
            let long = SineTone(frequency: 440, amplitude: 0.2).samples(seconds: 2, sampleRate: 16_000)
            let writer = try PlaybackWriter.stream(long, to: session.process.playbackPath, closeWhenDone: false)
            defer { writer.close() }
            _ = try session.client.waitForEvent(EventName.playStarted, timeout: 3) {
                $0.data["speech"]?.stringValue != "tone-1"
            }
            #expect(code(try session.client.send(CommandName.playTone)) == ErrorCode.playBusy)
            try session.client.send(CommandName.playStop).unwrap()
        }
    }
}

private func bandCenter(_ band: Int) -> Double {
    let edges = SpectrumBands.edges()
    return (edges[band] * edges[band + 1]).squareRoot()
}

private func bandFrames(_ client: HelperClient, _ key: String) -> [[Double]] {
    client.events(named: EventName.levels).compactMap { $0.data[key]?.arrayValue?.compactMap(\.doubleValue) }
}

private func captureBands(of samples: [Float], sampleRate: Int, label: String) throws -> [[Double]] {
    var frames: [[Double]] = []
    try withHelper(
        label,
        files: {
            [
                "--capture-file",
                try writeWAV(WAVAudio(sampleRate: sampleRate, channels: 1, interleavedSamples: samples), into: $0),
            ]
        }
    ) { session throws in
        let reader = try CaptureReader(path: session.process.capturePath)
        defer { reader.close() }
        try session.client.send(CommandName.captureStart).unwrap()
        _ = try session.client.waitForEvent(EventName.captureStopped, timeout: 5)
        usleep(100_000)
        frames = bandFrames(session.client, "inputBands")
    }
    return frames
}

private func playbackBands(of samples: [Float], sampleRate: Int, label: String) throws -> [[Double]] {
    var frames: [[Double]] = []
    try withHelper(label) { session throws in
        let writer = try PlaybackWriter.stream(
            samples, to: session.process.playbackPath, header: PlaybackHeader(sampleRate: sampleRate, speech: label))
        defer { writer.close() }
        _ = try session.client.waitForEvent(EventName.playFinished, timeout: 10)
        usleep(100_000)
        frames = bandFrames(session.client, "outputBands")
    }
    return frames
}

private let toneBand = 9
private let smallBandLeak = 0.1

@Suite struct SpectrumThroughTheHelper {
    @Test func aToneFedAsTheMicrophoneLightsItsBandAndNoOther() throws {
        let tone = SineTone(frequency: bandCenter(toneBand), amplitude: 0.02).samples(seconds: 1, sampleRate: 48_000)
        let frames = try captureBands(of: tone, sampleRate: 48_000, label: "bandtone")
        #expect(frames.count >= 20)
        #expect(frames.allSatisfy { $0.count == SpectrumBands.count })
        let steady = frames.dropFirst(3).dropLast(3)
        #expect(steady.allSatisfy { $0[toneBand] > 0.6 })
        #expect(
            steady.allSatisfy { frame in
                frame.enumerated().allSatisfy { $0.offset == toneBand || $0.element <= smallBandLeak }
            })
    }

    @Test func aSilentMicrophoneGivesZeros() throws {
        let frames = try captureBands(
            of: Signal.silence(seconds: 1, sampleRate: 16_000), sampleRate: 16_000, label: "bandsilent")
        #expect(frames.count >= 20)
        #expect(frames.allSatisfy { $0 == [Double](repeating: 0, count: SpectrumBands.count) })
    }

    @Test func speechFedAsTheMicrophoneMovesManyBands() throws {
        let frames = try captureBands(
            of: Signal.speechLike(amplitude: 0.1, seconds: 2, sampleRate: 16_000), sampleRate: 16_000,
            label: "bandspeech")
        #expect((frames.map { $0.filter { $0 > 0.2 }.count }.max() ?? 0) >= 12)
        let moving = (0..<SpectrumBands.count).filter { band in
            let values = frames.map { $0[band] }
            return (values.max() ?? 0) - (values.min() ?? 0) > 0.3
        }
        #expect(moving.count >= 12)
    }

    @Test func theAssistantsOwnSpeechMovesTheOutputBands() throws {
        let frames = try playbackBands(
            of: Signal.speechLike(amplitude: 0.3, seconds: 2, sampleRate: 24_000), sampleRate: 24_000,
            label: "bandplayed")
        #expect(frames.count >= 30)
        let moving = (0..<SpectrumBands.count).filter { band in
            let values = frames.map { $0[band] }
            return (values.max() ?? 0) - (values.min() ?? 0) > 0.3
        }
        #expect(moving.count >= 12)
    }

    @Test func aSteadyPlayedSoundGivesNoZeroLevelWhileItSounds() throws {
        try withHelper("steadylevel") { session throws in
            let tone = SineTone(frequency: 440, amplitude: 0.5).samples(seconds: 1, sampleRate: 24_000)
            let writer = try PlaybackWriter.stream(
                tone, to: session.process.playbackPath, header: PlaybackHeader(sampleRate: 24_000, speech: "steady"))
            defer { writer.close() }
            _ = try session.client.waitForEvent(EventName.playFinished, timeout: 10)
            usleep(100_000)
            let levels = session.client.events(named: EventName.levels).compactMap { $0.data["output"]?.doubleValue }
            let first = levels.firstIndex { $0 > 0.2 } ?? 0
            let last = levels.lastIndex { $0 > 0.2 } ?? 0
            #expect(last > first, "\(levels)")
            #expect(!levels[first...last].contains(0), "\(levels)")
        }
    }

    @Test func aPlayedToneLightsItsOutputBandAndNoOther() throws {
        let frames = try playbackBands(
            of: SineTone(frequency: bandCenter(toneBand), amplitude: 0.02).samples(seconds: 1, sampleRate: 24_000),
            sampleRate: 24_000, label: "bandplaytone")
        let lit = frames.filter { $0[toneBand] > 0.6 }
        #expect(lit.count >= 20)
        let steady = lit.dropFirst(3).dropLast(3)
        #expect(
            steady.allSatisfy { frame in
                frame.enumerated().allSatisfy { $0.offset == toneBand || $0.element <= smallBandLeak }
            }, "\(lit)")
    }
}
