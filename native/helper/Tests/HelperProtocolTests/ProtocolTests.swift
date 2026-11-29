import Carbon
import Foundation
import Testing
@testable import HelperProtocol

@Suite struct ControlRequestParsing {
    @Test func aWellFormedLineBecomesARequestWithItsParams() throws {
        let line = Data(#"{"id":7,"command":"play.duck","params":{"level":0.5}}"#.utf8)
        let request = try ControlRequest.parse(line: line).get()
        #expect(request.id == 7)
        #expect(request.command == "play.duck")
        #expect(try request.number("level") == 0.5)
    }

    @Test func aLineThatIsNotJSONAnswersInvalidJSONWithANullId() {
        guard case .failure(let failure) = ControlRequest.parse(line: Data("garbage".utf8)) else {
            Issue.record("garbage parsed")
            return
        }
        #expect(failure.id == .null)
        #expect(failure.failure.code == ErrorCode.invalidJSON)
    }

    @Test func aRequestWithoutCommandKeepsItsIdInTheError() {
        guard case .failure(let failure) = ControlRequest.parse(line: Data(#"{"id":"x"}"#.utf8)) else {
            Issue.record("parsed without command")
            return
        }
        #expect(failure.id == "x")
        #expect(failure.failure.code == ErrorCode.missingCommand)
    }

    @Test func paramsThatAreNotAnObjectAreRefused() {
        guard
            case .failure(let failure) = ControlRequest.parse(line: Data(#"{"id":1,"command":"a","params":[1]}"#.utf8))
        else {
            Issue.record("array params accepted")
            return
        }
        #expect(failure.failure.code == ErrorCode.invalidParams)
    }

    @Test func aParamOfTheWrongTypeIsAnInvalidParam() throws {
        let request = ControlRequest(id: 1, command: "x", params: ["level": "loud"])
        #expect(throws: ControlFailure.invalidParam("level", "must be a number")) { try request.number("level") }
    }

    @Test func aMissingRequiredStringIsAMissingParam() {
        let request = ControlRequest(id: 1, command: "x")
        #expect(throws: ControlFailure.missingParam("title")) { try request.requiredString("title") }
    }

    @Test func anIntegerParamRefusesFractions() {
        let request = ControlRequest(id: 1, command: "x", params: ["windowId": 1.5])
        #expect(throws: ControlFailure.invalidParam("windowId", "must be an integer")) {
            try request.integer("windowId")
        }
    }
}

@Suite struct ControlLines {
    @Test func everyLineEndsInOneNewlineAndHasNoOtherNewline() throws {
        let line = ControlLine.success(id: "a", result: ["text": "two\nlines"])
        #expect(line.last == 0x0A)
        #expect(line.dropLast().contains(0x0A) == false)
    }

    @Test func aSuccessLineParsesBackAsTheSameResult() throws {
        let line = ControlLine.success(id: "a", result: ["n": 3])
        guard case .response(let id, .success(let result)) = ControlInbound.parse(line: line.dropLast()) else {
            Issue.record("not a success")
            return
        }
        #expect(id == "a")
        #expect(result["n"]?.intValue == 3)
    }

    @Test func aFailureLineCarriesCodeAndPermission() throws {
        let line = ControlLine.failure(id: 2, failure: .permissionMissing(.accessibility))
        guard case .response(_, .failure(let failure)) = ControlInbound.parse(line: line.dropLast()) else {
            Issue.record("not a failure")
            return
        }
        #expect(failure.code == ErrorCode.permissionMissing)
        #expect(failure.permission == "accessibility")
    }

    @Test func anEventLineCarriesNameTimeAndData() {
        let line = ControlLine.event(name: EventName.levels, uptimeNanoseconds: 123, data: ["input": 0.5])
        guard case .event(let name, let uptime, let data) = ControlInbound.parse(line: line.dropLast()) else {
            Issue.record("not an event")
            return
        }
        #expect(name == EventName.levels)
        #expect(uptime == 123)
        #expect(data["input"]?.doubleValue == 0.5)
    }

    @Test func wholeNumbersEncodeWithoutAFraction() {
        #expect(String(bytes: JSONValue.number(3).lineEncoded, encoding: .utf8) == "3\n")
    }
}

@Suite struct LineFraming {
    @Test func aLineSplitAcrossReadsComesOutWhole() {
        var framer = LineFramer()
        #expect(framer.append(Data("{\"a\":".utf8)).isEmpty)
        #expect(framer.append(Data("1}\n".utf8)) == [.line(Data("{\"a\":1}".utf8))])
    }

    @Test func severalLinesInOneReadComeOutInOrderAndBlankLinesAreSkipped() {
        var framer = LineFramer()
        #expect(framer.append(Data("a\n\nb\r\nc".utf8)) == [.line(Data("a".utf8)), .line(Data("b".utf8))])
        #expect(framer.append(Data("\n".utf8)) == [.line(Data("c".utf8))])
    }

    @Test func anOverlongLineIsReportedOnceAndTheNextLineStillWorks() {
        var framer = LineFramer(maximumLineBytes: 8)
        #expect(framer.append(Data("0123456789".utf8)) == [.overflow])
        #expect(framer.append(Data("more\nok\n".utf8)) == [.line(Data("ok".utf8))])
    }
}

@Suite struct PCMConversion {
    @Test func int16RoundTripKeepsTheSampleWithinOneStep() {
        let samples: [Float] = [0, 0.5, -0.5, 0.999, -1]
        let back = PCM.floats(fromInt16LittleEndian: PCM.int16LittleEndianData(from: samples))
        for (original, decoded) in zip(samples, back) { #expect(abs(original - decoded) < 1.0 / 16384) }
    }

    @Test func samplesBeyondFullScaleAreClipped() {
        let data = PCM.int16LittleEndianData(from: [2, -2])
        #expect(PCM.floats(fromInt16LittleEndian: data).map { ($0 * 32768).rounded() } == [32767, -32767])
    }

    @Test func theBytesAreLittleEndian() {
        #expect([UInt8](PCM.int16LittleEndianData(from: [Float(256) / 32767])) == [0x00, 0x01])
    }

    @Test func theRootMeanSquareOfASineIsItsAmplitudeOverRootTwo() {
        let tone = SineTone(frequency: 1000, amplitude: 0.5).samples(seconds: 1, sampleRate: 16_000)
        #expect(abs(PCM.rootMeanSquare(tone) - 0.5 / 2.0.squareRoot()) < 0.001)
    }

    @Test func silenceIsMinus120Decibels() {
        #expect(PCM.decibelsFullScale(rootMeanSquare: 0) == -120)
        #expect(abs(PCM.decibelsFullScale(rootMeanSquare: 0.1) + 20) < 0.0001)
    }

    @Test func takingALevelResetsTheAccumulator() {
        var accumulator = LevelAccumulator()
        accumulator.add([1, -1])
        #expect(accumulator.take() == 1)
        #expect(accumulator.take() == 0)
    }
}

@Suite struct WAVFiles {
    @Test func anInt16FileRoundTrips() throws {
        let audio = WAVAudio(sampleRate: 48_000, channels: 2, interleavedSamples: [0, 0.5, -0.5, 0.25])
        let parsed = try WAVAudio.parse(audio.encodedInt16())
        #expect(parsed.sampleRate == 48_000)
        #expect(parsed.channels == 2)
        #expect(parsed.frameCount == 2)
        #expect(abs(parsed.interleavedSamples[1] - 0.5) < 0.0001)
    }

    @Test func aFloatFileIsRead() throws {
        var data = WAVHeader.int16(sampleRate: 16_000, channels: 1, dataBytes: 8)
        data.replaceSubrange(20..<22, with: [3, 0])
        data.replaceSubrange(34..<36, with: [32, 0])
        for value: Float in [0.25, -0.75] {
            withUnsafeBytes(of: value.bitPattern.littleEndian) { data.append(contentsOf: $0) }
        }
        #expect(try WAVAudio.parse(data).interleavedSamples == [0.25, -0.75])
    }

    @Test func somethingThatIsNotAWAVIsRefused() {
        #expect(throws: WAVError.self) { try WAVAudio.parse(Data("hello world, not riff".utf8)) }
    }

    @Test func theFileWriterKeepsTheHeaderSizesRight() throws {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("writer-\(UUID().uuidString).wav")
        defer { try? FileManager.default.removeItem(at: url) }
        let writer = try WAVFileWriter(url: url, sampleRate: 8_000, channels: 1)
        try writer.append(interleaved: [0.1, 0.2])
        try writer.append(interleaved: [0.3])
        writer.close()
        let parsed = try WAVAudio.parse(Data(contentsOf: url))
        #expect(parsed.frameCount == 3)
    }
}

@Suite struct Hotkeys {
    @Test func theKeyCodesMatchCarbon() throws {
        #expect(try HotkeySpec.parse(key: "F19", modifiers: []).keyCode == UInt32(kVK_F19))
        #expect(try HotkeySpec.parse(key: "space", modifiers: ["control"]).keyCode == UInt32(kVK_Space))
        #expect(try HotkeySpec.parse(key: "k", modifiers: ["command"]).keyCode == UInt32(kVK_ANSI_K))
        #expect(try HotkeySpec.parse(key: "F1", modifiers: []).keyCode == UInt32(kVK_F1))
        #expect(try HotkeySpec.parse(key: "f13", modifiers: []).keyCode == UInt32(kVK_F13))
    }

    @Test func theModifierMasksMatchCarbon() throws {
        let spec = try HotkeySpec.parse(key: "a", modifiers: ["Command", "shift", "option", "control"])
        #expect(spec.carbonModifiers == UInt32(cmdKey | shiftKey | optionKey | controlKey))
        #expect(spec.modifiers == ["command", "control", "option", "shift"])
    }

    @Test func aLetterAloneWouldStealTypingAndIsRefused() {
        #expect(throws: HotkeySpec.ParseError.needsModifier("a")) { try HotkeySpec.parse(key: "a", modifiers: []) }
        #expect(throws: HotkeySpec.ParseError.needsModifier("a")) {
            try HotkeySpec.parse(key: "a", modifiers: ["shift"])
        }
    }

    @Test func unknownKeysAndModifiersAreNamed() {
        #expect(throws: HotkeySpec.ParseError.unknownKey("hyper")) { try HotkeySpec.parse(key: "hyper", modifiers: []) }
        #expect(throws: HotkeySpec.ParseError.unknownModifier("fn")) {
            try HotkeySpec.parse(key: "f5", modifiers: ["fn"])
        }
    }
}

@Suite struct CatalogAndSettings {
    @Test func everyCommandNameIsUnique() {
        let names = CommandCatalog.all.map(\.name)
        #expect(Set(names).count == names.count)
    }

    @Test func onlyTheTestHooksAreTestModeOnly() {
        #expect(
            CommandCatalog.all.filter(\.testModeOnly).map(\.name) == [
                CommandName.testInjectHotkey, CommandName.testSetCaptureFile, CommandName.testMenuSelect,
                CommandName.testWindowScript, CommandName.testWindowPointer,
            ])
    }

    @Test func theCommandsThatTouchAPermissionDeclareIt() {
        #expect(CommandCatalog.descriptor(named: CommandName.captureStart)?.permission == .microphone)
        #expect(CommandCatalog.descriptor(named: CommandName.windowFocus)?.permission == .accessibility)
        #expect(CommandCatalog.descriptor(named: CommandName.notificationShow)?.permission == .notifications)
        #expect(CommandCatalog.descriptor(named: CommandName.windowList)?.permissionForExtraDetail == .screenRecording)
    }

    @Test func listeningStartsWithVoiceProcessingOffAndTheLeastDucking() {
        #expect(VoiceProcessingSettings.listeningOnly.enabled == false)
        #expect(VoiceProcessingSettings.listeningOnly.otherAudioDuckingLevel == .min)
    }

    @Test func voiceProcessingParamsOverrideOnlyWhatTheyName() throws {
        let request = ControlRequest(
            id: 1, command: "x", params: ["voiceProcessing": true, "otherAudioDuckingLevel": "max"])
        let settings = try VoiceProcessingSettings.listeningOnly.applying(request)
        #expect(settings == VoiceProcessingSettings(enabled: true, otherAudioDuckingLevel: .max, advancedDucking: true))
    }

    @Test func anUnknownDuckingLevelIsRefused() {
        let request = ControlRequest(id: 1, command: "x", params: ["otherAudioDuckingLevel": "loud"])
        #expect(throws: ControlFailure.self) { try VoiceProcessingSettings.listeningOnly.applying(request) }
    }

    @Test func theProcessListLeavesOutTheHelperAndDuplicates() {
        let processes = [
            AudioInputProcess(pid: 9, bundleId: "b", executable: nil),
            AudioInputProcess(pid: 3, bundleId: "a", executable: "/a"),
            AudioInputProcess(pid: 9, bundleId: "b", executable: nil),
            AudioInputProcess(pid: 5, bundleId: nil, executable: nil),
        ]
        #expect(AudioInputProcess.normalized(processes, excluding: 5).map(\.pid) == [3, 9])
    }

    @Test func aProcessEntryRoundTripsThroughJSON() {
        let entry = AudioInputProcess(pid: 42, bundleId: "com.example", executable: nil)
        #expect(AudioInputProcess(json: entry.json) == entry)
    }
}

@Suite struct PlaybackHeaders {
    @Test func aStreamThatDoesNotStartWithTheMagicIsRawSixteenKilohertz() {
        #expect(PlaybackHeader.detect(Data([0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08])) == .raw)
        #expect(PlaybackHeader.detect(Data("CCPCX".utf8)) == .raw)
    }

    @Test func aPartOfTheMagicWaitsForMoreBytesUnlessTheStreamEnded() {
        #expect(PlaybackHeader.detect(Data("CCP".utf8)) == .needMoreBytes)
        #expect(PlaybackHeader.detect(Data("CCP".utf8), streamEnded: true) == .raw)
        #expect(PlaybackHeader.detect(Data(), streamEnded: true) == .raw)
        #expect(PlaybackHeader.detect(Data("CCPCM/1 rate=24".utf8)) == .needMoreBytes)
    }

    @Test func aHeaderGivesTheRateTheSpeechAndHowManyBytesItTook() {
        let bytes = Data("CCPCM/1 rate=24000 speech=reply-42\n".utf8) + Data([0x10, 0x20])
        #expect(
            PlaybackHeader.detect(bytes)
                == .header(PlaybackHeader(sampleRate: 24_000, speech: "reply-42"), consumedBytes: bytes.count - 2))
    }

    @Test func theFieldsMayComeInAnyOrderAndRateDefaultsToSixteenKilohertz() {
        #expect(
            PlaybackHeader.detect(Data("CCPCM/1 speech=a\n".utf8))
                == .header(PlaybackHeader(sampleRate: 16_000, speech: "a"), consumedBytes: 17))
        #expect(
            PlaybackHeader.detect(Data("CCPCM/1 speech=a rate=16000\n".utf8))
                == .header(PlaybackHeader(sampleRate: 16_000, speech: "a"), consumedBytes: 28))
    }

    @Test func aWrongRateAnUnknownFieldOrABadSpeechIsInvalid() {
        for line in [
            "CCPCM/1 rate=44100\n", "CCPCM/1 rate=24000 volume=2\n", "CCPCM/1 speech=has/slash\n", "CCPCM/1 rate\n",
            "CCPCM/1 \n",
        ] {
            guard case .invalid = PlaybackHeader.detect(Data(line.utf8)) else {
                Issue.record("accepted \(line)")
                continue
            }
        }
    }

    @Test func aHeaderWithoutNewlineInsideTheLimitIsInvalid() {
        let long = Data("CCPCM/1 ".utf8) + Data(repeating: 0x61, count: PlaybackHeader.maximumBytes)
        guard case .invalid = PlaybackHeader.detect(long) else {
            Issue.record("accepted an endless header")
            return
        }
    }

    @Test func theLineAClientWritesParsesBack() {
        let header = PlaybackHeader(sampleRate: 24_000, speech: "s.1")
        #expect(PlaybackHeader.detect(header.line) == .header(header, consumedBytes: header.line.count))
    }
}

private let fixtureURL = URL(fileURLWithPath: #filePath)
    .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    .appendingPathComponent("protocol/messages.json")

private func loadFixture() throws -> JSONValue {
    try JSONValue.decode(Data(contentsOf: fixtureURL))
}

private func lineData(_ value: JSONValue) -> Data {
    value.lineEncoded.dropLast()
}

@Suite struct SharedFixture {
    @Test func theFixtureListsExactlyTheCommandsEventsAndErrorCodesOfTheHelper() throws {
        let fixture = try loadFixture()
        #expect(Set(fixture["commands"]?.objectValue?.keys.map { $0 } ?? []) == Set(CommandCatalog.all.map(\.name)))
        #expect(Set(fixture["events"]?.objectValue?.keys.map { $0 } ?? []) == Set(EventName.all))
        #expect(fixture["errorCodes"]?.arrayValue?.compactMap(\.stringValue) == ErrorCode.all)
        #expect(fixture["protocolVersion"]?.intValue == ProtocolVersion.current)
    }

    @Test func everyFixtureRequestParsesAsTheCommandItIsFiledUnder() throws {
        for (name, entry) in try loadFixture()["commands"]?.objectValue ?? [:] {
            let request = try #require(entry["request"])
            let parsed = try ControlRequest.parse(line: lineData(request)).get()
            #expect(parsed.command == name)
        }
    }

    @Test func everyFixtureResponseAndFailureParsesAsAResponse() throws {
        let fixture = try loadFixture()
        for (name, entry) in fixture["commands"]?.objectValue ?? [:] {
            guard case .response(_, .success) = ControlInbound.parse(line: lineData(try #require(entry["response"])))
            else {
                Issue.record("the response of \(name) is not a success line")
                continue
            }
        }
        for (name, failure) in fixture["failures"]?.objectValue ?? [:] {
            guard case .response(_, .failure(let parsed)) = ControlInbound.parse(line: lineData(failure)) else {
                Issue.record("failure \(name) is not a failure line")
                continue
            }
            #expect(ErrorCode.all.contains(parsed.code))
        }
    }

    @Test func everyFixtureEventParsesWithTheNameItIsFiledUnder() throws {
        for (name, entry) in try loadFixture()["events"]?.objectValue ?? [:] {
            guard case .event(let parsedName, _, _) = ControlInbound.parse(line: lineData(try #require(entry["line"])))
            else {
                Issue.record("\(name) is not an event line")
                continue
            }
            #expect(parsedName == name)
        }
    }

    @Test func theFixtureHeaderLineIsAValidPlaybackHeader() throws {
        let header = try #require(try loadFixture()["playbackHeader"])
        let line = try #require(header["line"]?.stringValue)
        #expect(
            PlaybackHeader.detect(Data(line.utf8))
                == .header(PlaybackHeader(sampleRate: 24_000, speech: "reply-42"), consumedBytes: line.utf8.count))
        #expect(header["sampleRates"]?.arrayValue?.compactMap(\.intValue) == PlaybackHeader.sampleRates)
    }
}
