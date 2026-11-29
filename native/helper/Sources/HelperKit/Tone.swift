import Foundation

enum Tone {
    static let sampleRate = 24_000
    static let peak: Float = 0.12
    static let fadeSeconds = 0.012
    static let notes: [(frequency: Double, seconds: Double)] = [(659.25, 0.09), (440.0, 0.15)]

    static func asleep() -> [Float] {
        notes.flatMap { note(frequency: $0.frequency, seconds: $0.seconds) }
    }

    static func note(frequency: Double, seconds: Double) -> [Float] {
        let count = Int(Double(sampleRate) * seconds)
        let fade = max(1, Int(Double(sampleRate) * fadeSeconds))
        return (0..<count).map { index in
            let edge = min(index, count - 1 - index)
            let envelope = edge >= fade ? 1.0 : 0.5 - 0.5 * cos(Double.pi * Double(edge) / Double(fade))
            let phase = 2 * Double.pi * frequency * Double(index) / Double(sampleRate)
            return Float(sin(phase) * envelope) * peak
        }
    }

    static var durationMilliseconds: Double {
        notes.reduce(0) { $0 + $1.seconds } * 1000
    }
}
