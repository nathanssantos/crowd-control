import Darwin
import Foundation
import HelperProtocol

struct FirstSoundWait {
    static let pollMicroseconds: useconds_t = 10_000

    let route: AudioRoute
    let window: FirstSoundWindow

    init(route: AudioRoute, opensOutput: Bool) {
        self.route = route
        window = FirstSoundWindow.opening(opensOutput ? [route.input, route.output] : [route.input])
    }

    func run(
        inputFormat: () -> AudioStreamFormat?, signals: () -> FirstSoundSignals, restartEngine: () throws -> Void
    ) throws -> FirstSoundReport {
        var watch = FirstSoundWatch(window: window, startedAtNanoseconds: uptimeNanoseconds())
        while true {
            let now = uptimeNanoseconds()
            switch watch.step(atNanoseconds: now, signals: signals()) {
            case .keepWaiting:
                usleep(FirstSoundWait.pollMicroseconds)
            case .restartEngine:
                watch.engineRestarted(atNanoseconds: now)
                try? restartEngine()
            case .arrived(let report):
                return report
            case .failed(let report):
                throw ControlFailure(
                    code: ErrorCode.captureFailed,
                    message: report.failureMessage(device: route.input, format: inputFormat()))
            }
        }
    }
}
