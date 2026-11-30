import Testing

@testable import HelperProtocol

private let builtIn = AudioDevice(id: "built-in", name: "MacBook Microphone", transport: .builtIn)
private let headset = AudioDevice(id: "headset", name: "Office Headset", transport: .bluetooth)
private let speakers = AudioDevice(id: "speakers", name: "MacBook Speakers", transport: .builtIn)
private let headphones = AudioDevice(id: "headphones", name: "Desk Headphones", transport: .usb)

private let laptop = AudioRoute(input: builtIn, output: speakers)

private func step(builtOn: AudioRoute = laptop, now: AudioRoute, use: EngineUse) -> RouteFollowStep {
    RouteFollowCheck(builtOn: builtOn, now: now, use: use).step
}

@Suite struct FollowingTheDefaultDevices {
    @Test func aNewDefaultInputRebuildsARunningCaptureButNotAnIdleHelper() {
        let moved = AudioRoute(input: headset, output: speakers)
        #expect(step(now: moved, use: EngineUse(input: .healthy, output: .unused)) == .rebuild)
        #expect(step(now: moved, use: .idle) == .nothingToDo)
        #expect(step(now: moved, use: EngineUse(input: .unused, output: .healthy)) == .nothingToDo)
    }

    @Test func aNewDefaultOutputRebuildsOnlyWhatIsPlaying() {
        let moved = AudioRoute(input: builtIn, output: headphones)
        #expect(step(now: moved, use: EngineUse(input: .unused, output: .healthy)) == .rebuild)
        #expect(step(now: moved, use: EngineUse(input: .healthy, output: .unused)) == .nothingToDo)
    }

    @Test func anEngineThatStoppedItselfIsRebuiltOnTheSameDevices() {
        #expect(step(now: laptop, use: EngineUse(input: .interrupted, output: .unused)) == .rebuild)
        #expect(step(now: laptop, use: EngineUse(input: .unused, output: .interrupted)) == .rebuild)
        #expect(step(now: laptop, use: EngineUse(input: .healthy, output: .healthy)) == .nothingToDo)
    }

    @Test func withoutAnyInputDeviceACaptureWaitsInsteadOfFailingOverAndOver() {
        let noInput = AudioRoute(input: nil, output: speakers)
        #expect(step(now: noInput, use: EngineUse(input: .interrupted, output: .unused)) == .waitForDevice)
        #expect(step(now: noInput, use: EngineUse(input: .unused, output: .interrupted)) == .rebuild)
    }

    @Test func aRenameKeepsTheEngineBecauseTheDeviceIsTheSame() {
        let renamed = AudioRoute(
            input: AudioDevice(id: "built-in", name: "Renamed Microphone", transport: .builtIn), output: speakers)
        #expect(step(now: renamed, use: EngineUse(input: .healthy, output: .healthy)) == .nothingToDo)
    }

    @Test func nothingIsDecidedWhileTheEnginesAreStillStarting() {
        let moved = AudioRoute(input: headset, output: headphones)
        let starting = EngineUse(input: .interrupted, output: .interrupted, settling: true)
        #expect(step(now: moved, use: starting) == .checkAgainLater)
    }

    @Test func theRouteJSONNamesBothSidesAndNullForAMissingOne() {
        let route = AudioRoute(input: headset, output: nil)
        #expect(route.json["input"]?["transport"] == "bluetooth")
        #expect(route.json["input"]?["name"] == "Office Headset")
        #expect(route.json["output"] == .null)
    }
}

@Suite struct PacingTheRebuilds {
    @Test func theFirstTriggerWaitsAQuarterSecondSoABurstOfNotificationsCoalesces() {
        var pacing = RebuildPacing()
        #expect(pacing.delayForTrigger(atSeconds: 100, routeChanged: false) == 0.25)
    }

    @Test func rebuildsThatKeepComingWithoutARouteChangeBackOffUpToEightSeconds() {
        var pacing = RebuildPacing()
        var delays: [Double] = []
        for attempt in 0..<8 {
            let now = 100 + Double(attempt)
            delays.append(pacing.delayForTrigger(atSeconds: now, routeChanged: false))
            pacing.rebuilt(atSeconds: now)
        }
        #expect(delays == [0.25, 0.5, 1, 2, 4, 8, 8, 8])
    }

    @Test func aRealRouteChangeOrAQuietSpellStartsOverFromAQuarterSecond() {
        var pacing = RebuildPacing()
        for attempt in 0..<4 { pacing.rebuilt(atSeconds: 100 + Double(attempt)) }
        #expect(pacing.delayForTrigger(atSeconds: 104, routeChanged: false) == 4)
        #expect(pacing.delayForTrigger(atSeconds: 104, routeChanged: true) == 0.25)
        for attempt in 0..<4 { pacing.rebuilt(atSeconds: 105 + Double(attempt)) }
        #expect(pacing.delayForTrigger(atSeconds: 108 + RebuildPacing.quietSeconds, routeChanged: false) == 0.25)
    }
}
