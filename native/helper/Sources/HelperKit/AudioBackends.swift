import AVFoundation
import Foundation
import HelperProtocol

struct PlaybackStopReport {
    let wasPlaying: Bool
    let silencedAfterMilliseconds: Double
    let method: String
    let details: [String: JSONValue]

    var json: JSONValue {
        var fields = details
        fields["wasPlaying"] = .bool(wasPlaying)
        fields["silencedAfterMs"] = .number(silencedAfterMilliseconds)
        fields["method"] = .string(method)
        return .object(fields)
    }
}

struct CaptureRequest {
    let settings: VoiceProcessingSettings
    let sink: CaptureSink
    let ended: () -> Void
}

protocol AudioBackend: AnyObject {
    var captureSource: String { get }
    var isCapturing: Bool { get }
    var captureStartedAtUptimeNanoseconds: UInt64? { get }
    var captureFirstAudio: CaptureFirstAudio? { get }
    var currentChoice: () -> AudioDeviceChoice { get set }
    var inputLatencyNanoseconds: UInt64 { get }
    var outputLatencyNanoseconds: UInt64 { get }
    var speech: SpeechSource { get }
    var onSpeechMarks: (([SpeechMark]) -> Void)? { get set }
    var onEngineInterrupted: (() -> Void)? { get set }
    var onEngineStarted: ((AudioEngineReport) -> Void)? { get set }
    var onEngineFailed: ((AudioEngineFailure) -> Void)? { get set }
    var engineUse: EngineUse { get }
    func startCapture(_ request: CaptureRequest, completion: @escaping (ControlFailure?) -> Void)
    func applyVoiceProcessing(_ settings: VoiceProcessingSettings, completion: @escaping (ControlFailure?) -> Void)
    func stopCapture(completion: @escaping () -> Void)
    func playbackDemanded() throws
    func stopPlayback(completion: @escaping (PlaybackStopReport) -> Void)
    func setVolume(_ volume: Float)
    func scheduleIdleCheck()
    func rebuildEngines(completion: @escaping (ControlFailure?) -> Void)
    func devicesChanged()
    func shutdown()
}

func millisecondsSince(_ start: UInt64) -> Double {
    Double(uptimeNanoseconds() - start) / 1e6
}

extension DuckingLevel {
    var avLevel: AVAudioVoiceProcessingOtherAudioDuckingConfiguration.Level {
        switch self {
        case .default: return .default
        case .min: return .min
        case .mid: return .mid
        case .max: return .max
        }
    }
}
