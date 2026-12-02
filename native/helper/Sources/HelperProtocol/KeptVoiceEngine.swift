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
        stillRunning && builtOn == now
    }
}
