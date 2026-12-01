import Testing

@testable import HelperProtocol

private let builtIn = AudioDevice(id: "built-in", name: "MacBook Microphone", transport: .builtIn)
private let headset = AudioDevice(id: "headset", name: "Office Headset", transport: .bluetooth)
private let speakers = AudioDevice(id: "speakers", name: "MacBook Speakers", transport: .builtIn)
private let callProfile = AudioStreamFormat(sampleRate: 16_000, channels: 1)

private let millisecond: UInt64 = 1_000_000
private let nothing = FirstSoundSignals(soundArrived: false, anyBuffer: false, engineStopped: false)
private let sound = FirstSoundSignals(soundArrived: true, anyBuffer: true, engineStopped: false)
private let silence = FirstSoundSignals(soundArrived: false, anyBuffer: true, engineStopped: false)
private let stopped = FirstSoundSignals(soundArrived: false, anyBuffer: false, engineStopped: true)

private func report(waited milliseconds: UInt64, restarts: Int = 0, anyBuffer: Bool = false) -> FirstSoundReport {
    FirstSoundReport(waitedNanoseconds: milliseconds * millisecond, engineRestarts: restarts, heardAnyBuffer: anyBuffer)
}

@Suite struct WaitingForTheFirstSound {
    @Test func aBluetoothDeviceOnEitherSideOfTheEngineGetsTheLongerWait() {
        #expect(FirstSoundWindow.opening([headset]) == .bluetooth)
        #expect(FirstSoundWindow.opening([builtIn, headset]) == .bluetooth)
        #expect(FirstSoundWindow.opening([builtIn, speakers]) == .wired)
        #expect(FirstSoundWindow.opening([nil]) == .wired)
        #expect(FirstSoundWindow.bluetooth.waitNanoseconds > 1_500 * millisecond)
    }

    @Test func aBluetoothMicrophoneWhoseFirstAudioComesAfterOneAndAHalfSecondsStarts() {
        let watch = FirstSoundWatch(window: .opening([headset]), startedAtNanoseconds: 0)
        #expect(watch.step(atNanoseconds: 1_499 * millisecond, signals: nothing) == .keepWaiting)
        #expect(
            watch.step(atNanoseconds: 1_500 * millisecond, signals: sound)
                == .arrived(report(waited: 1_500, anyBuffer: true)))
    }

    @Test func aBuiltInMicrophoneThatNeverDeliversAudioStillFailsAfterEightHundredMilliseconds() {
        let watch = FirstSoundWatch(window: .opening([builtIn]), startedAtNanoseconds: 0)
        #expect(watch.step(atNanoseconds: 799 * millisecond, signals: nothing) == .keepWaiting)
        #expect(watch.step(atNanoseconds: 800 * millisecond, signals: nothing) == .failed(report(waited: 800)))
    }

    @Test func aBluetoothMicrophoneThatNeverDeliversAudioFailsAfterFourSeconds() {
        let watch = FirstSoundWatch(window: .opening([headset]), startedAtNanoseconds: 0)
        #expect(watch.step(atNanoseconds: 3_999 * millisecond, signals: silence) == .keepWaiting)
        #expect(
            watch.step(atNanoseconds: 4_000 * millisecond, signals: silence)
                == .failed(report(waited: 4_000, anyBuffer: true)))
    }

    @Test func anEngineStoppedByTheHeadsetSwitchingProfilesIsRestartedOnceAndThenHeard() {
        var watch = FirstSoundWatch(window: .opening([headset]), startedAtNanoseconds: 0)
        #expect(watch.step(atNanoseconds: 300 * millisecond, signals: stopped) == .restartEngine)
        watch.engineRestarted(atNanoseconds: 300 * millisecond)
        #expect(watch.step(atNanoseconds: 450 * millisecond, signals: stopped) == .keepWaiting)
        #expect(watch.step(atNanoseconds: 1_000 * millisecond, signals: nothing) == .keepWaiting)
        #expect(
            watch.step(atNanoseconds: 1_500 * millisecond, signals: sound)
                == .arrived(report(waited: 1_500, restarts: 1, anyBuffer: true)))
    }

    @Test func aRestartLateInTheWaitGivesAFreshWaitButNeverPastTheLongestOne() {
        var wired = FirstSoundWatch(window: .opening([builtIn]), startedAtNanoseconds: 0)
        wired.engineRestarted(atNanoseconds: 700 * millisecond)
        #expect(wired.step(atNanoseconds: 1_499 * millisecond, signals: nothing) == .keepWaiting)
        #expect(
            wired.step(atNanoseconds: 1_500 * millisecond, signals: nothing)
                == .failed(report(waited: 1_500, restarts: 1)))
        var bluetooth = FirstSoundWatch(window: .opening([headset]), startedAtNanoseconds: 0)
        bluetooth.engineRestarted(atNanoseconds: 5_000 * millisecond)
        #expect(bluetooth.step(atNanoseconds: 5_999 * millisecond, signals: nothing) == .keepWaiting)
        #expect(
            bluetooth.step(atNanoseconds: 6_000 * millisecond, signals: nothing)
                == .failed(report(waited: 6_000, restarts: 1)))
    }

    @Test func anEngineThatKeepsStoppingFailsAfterThreeRestartsInsteadOfLooping() {
        var watch = FirstSoundWatch(window: .opening([headset]), startedAtNanoseconds: 0)
        for restart in 0..<FirstSoundWatch.maximumEngineRestarts {
            let stoppedAt = UInt64(restart) * 300 * millisecond
            #expect(watch.step(atNanoseconds: stoppedAt, signals: stopped) == .restartEngine)
            watch.engineRestarted(atNanoseconds: stoppedAt)
        }
        #expect(
            watch.step(atNanoseconds: 1_000 * millisecond, signals: stopped)
                == .failed(report(waited: 1_000, restarts: 3)))
    }

    @Test func theFailureNamesTheDeviceItsNegotiatedFormatTheWaitAndTheRestarts() {
        #expect(
            report(waited: 6_000, restarts: 1).failureMessage(device: headset, format: callProfile)
                == "The microphone (Office Headset, bluetooth, 16000 Hz x1) started but delivered no audio in 6.0 s, "
                + "after 1 engine restart.")
        #expect(
            report(waited: 800, anyBuffer: true).failureMessage(device: builtIn, format: nil)
                == "The microphone (MacBook Microphone, builtIn) started but delivered only silence for 0.8 s.")
        #expect(
            report(waited: 1_000, restarts: 3).failureMessage(device: nil, format: nil)
                == "The microphone started but delivered no audio in 1.0 s, after 3 engine restarts.")
    }

    @Test func noNewStartAttemptBeginsTenSecondsAfterTheFirst() {
        #expect(EngineStartAttempts.mayBegin(firstAttemptAtNanoseconds: 0, nowNanoseconds: 9_999 * millisecond))
        #expect(!EngineStartAttempts.mayBegin(firstAttemptAtNanoseconds: 0, nowNanoseconds: 10_000 * millisecond))
    }

    @Test func theFirstAudioReportCarriesTheTimeTheDeviceAndItsNegotiatedFormat() {
        let first = CaptureFirstAudio(
            afterNanoseconds: 1_834_400_000, attempts: 2, engineRestarts: 1, input: headset, inputFormat: callProfile)
        #expect(first.json["afterMs"] == 1_834)
        #expect(first.json["attempts"] == 2)
        #expect(first.json["engineRestarts"] == 1)
        #expect(first.json["input"]?["transport"] == "bluetooth")
        #expect(first.json["inputFormat"]?["sampleRate"] == 16_000)
        #expect(first.json["inputFormat"]?["channels"] == 1)
        let unknown = CaptureFirstAudio(
            afterNanoseconds: 0, attempts: 1, engineRestarts: 0, input: nil, inputFormat: nil)
        #expect(unknown.json["input"] == .null)
        #expect(unknown.json["inputFormat"] == .null)
    }
}
