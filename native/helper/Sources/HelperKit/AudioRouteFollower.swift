import Foundation
import HelperProtocol

final class AudioRouteFollower {
    private let queue: DispatchQueue
    private let watcher: AudioRouteWatcher
    private let backend: AudioBackend
    var onDevicesChanged: ((AudioDevicesView) -> Void)?
    private var builtOn: AudioRoute
    private var published: AudioDevicesView
    private(set) var preference = AudioDevicePreference.followDefaults
    private var pacing = RebuildPacing()
    private var pendingCheck: DispatchWorkItem?
    private var rebuilding = false
    private var checkAfterRebuild = false
    private(set) var rebuilds = 0

    init(watcher: AudioRouteWatcher, backend: AudioBackend, queue: DispatchQueue) {
        self.queue = queue
        self.watcher = watcher
        self.backend = backend
        let catalog = watcher.catalog
        builtOn = AudioDeviceChoice(catalog: catalog, preference: .followDefaults).route
        published = AudioDevicesView(route: builtOn, catalog: catalog, preference: .followDefaults)
    }

    var view: AudioDevicesView { published }

    var choice: AudioDeviceChoice { AudioDeviceChoice(catalog: watcher.catalog, preference: preference) }

    func start() {
        watcher.start { [weak self] in self?.routeMayHaveChanged() }
        backend.onEngineInterrupted = { [weak self] in self?.schedule(routeChanged: false) }
    }

    func stop() {
        watcher.stop()
        backend.onEngineInterrupted = nil
        pendingCheck?.cancel()
        pendingCheck = nil
    }

    func prefer(_ next: AudioDevicePreference) {
        guard next != preference else { return }
        preference = next
        announce(published.route)
        routeMayHaveChanged()
    }

    private func routeMayHaveChanged() {
        backend.devicesChanged()
        schedule(routeChanged: choice.route != published.route)
    }

    private func schedule(routeChanged: Bool) {
        let delay = pacing.delayForTrigger(atSeconds: AudioRouteFollower.nowSeconds(), routeChanged: routeChanged)
        guard pendingCheck == nil || routeChanged else { return }
        pendingCheck?.cancel()
        let work = DispatchWorkItem { [weak self] in
            self?.pendingCheck = nil
            self?.check()
        }
        pendingCheck = work
        queue.asyncAfter(deadline: .now() + delay, execute: work)
    }

    private func check() {
        guard !rebuilding else {
            checkAfterRebuild = true
            return
        }
        let now = choice.route
        let use = backend.engineUse
        switch RouteFollowCheck(builtOn: builtOn, now: now, use: use).step {
        case .checkAgainLater:
            schedule(routeChanged: false)
        case .nothingToDo:
            builtOn = AudioRoute(
                input: use.input.running ? builtOn.input : now.input,
                output: use.output.running ? builtOn.output : now.output)
            announce(now)
        case .waitForDevice:
            announce(now)
        case .rebuild:
            rebuild(on: now)
        }
    }

    private func rebuild(on now: AudioRoute) {
        rebuilding = true
        rebuilds += 1
        pacing.rebuilt(atSeconds: AudioRouteFollower.nowSeconds())
        backend.rebuildEngines { [weak self] failure in
            guard let self else { return }
            self.rebuilding = false
            if let failure {
                FileHandle.standardError.write(
                    Data("crowd-control-helper: the audio devices did not switch: \(failure.message)\n".utf8))
                self.schedule(routeChanged: false)
            } else {
                self.builtOn = now
            }
            self.announce(now)
            let current = self.choice.route
            if self.checkAfterRebuild || current != now {
                self.checkAfterRebuild = false
                self.schedule(routeChanged: current != now)
            }
        }
    }

    private func announce(_ route: AudioRoute) {
        let next = AudioDevicesView(route: route, catalog: watcher.catalog, preference: preference)
        guard next != published else { return }
        published = next
        onDevicesChanged?(next)
    }

    private static func nowSeconds() -> Double {
        Double(uptimeNanoseconds()) / 1e9
    }
}
