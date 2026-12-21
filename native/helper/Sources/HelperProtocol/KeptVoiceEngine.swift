import Foundation

public enum CaptureEngineOrigin: String, Equatable, Sendable {
    case kept
    case built
}

public enum KeptVoiceEngine {
    public static func restarts(keptOn kept: AudioDeviceChoice?, wanted: AudioDeviceChoice) -> Bool {
        kept == wanted
    }

    public static func keepsAfterCapture(builtOn: AudioDeviceChoice, now: AudioDeviceChoice, stillRunning: Bool)
        -> Bool
    {
        stillRunning && staysKept(keptOn: builtOn, now: now)
    }

    public static func staysKept(keptOn kept: AudioDeviceChoice, now: AudioDeviceChoice) -> Bool {
        kept == now && !now.route.usesBluetooth
    }
}
