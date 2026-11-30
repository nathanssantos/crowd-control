import Foundation
import HelperProtocol

struct SimulatedInputStart: Equatable {
    var firstAudioAfterNanoseconds: UInt64?
    var profileSwitchAfterNanoseconds: UInt64?

    static let immediate = SimulatedInputStart(firstAudioAfterNanoseconds: 0, profileSwitchAfterNanoseconds: nil)
}

struct SimulatedInput: Equatable {
    var format: SimulatedInputFormat?
    var start: SimulatedInputStart
}

final class SimulatedInputOpening {
    private let start: SimulatedInputStart
    private let openedAt: UInt64
    private let profileSwitched: () -> Void
    private var switched = false
    private var stopped = false

    init(start: SimulatedInputStart, profileSwitched: @escaping () -> Void) {
        self.start = start
        openedAt = uptimeNanoseconds()
        self.profileSwitched = profileSwitched
    }

    func signals() -> FirstSoundSignals {
        let elapsed = uptimeNanoseconds() - openedAt
        if !switched, let switchAfter = start.profileSwitchAfterNanoseconds, elapsed >= switchAfter {
            switched = true
            stopped = true
            profileSwitched()
        }
        let delivering = !stopped && start.firstAudioAfterNanoseconds.map { elapsed >= $0 } == true
        return FirstSoundSignals(soundArrived: delivering, anyBuffer: delivering, engineStopped: stopped)
    }

    func restart() {
        stopped = false
    }
}
