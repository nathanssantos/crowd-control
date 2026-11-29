import Foundation
import HelperClient
import HelperProtocol

struct MeasureOptions {
    var binary: URL
    var runs = 20
    var captureRuns = 10
    var output: URL?
    var dataDirectory: URL?
    var voiceProcessing = false
    var duckingLevel = "min"
    var advancedDucking = true
    var seconds = 8.0
    var play: URL?
    var captureFile: URL?
    var framesOutput: URL?

    static func parse(_ arguments: [String]) -> MeasureOptions {
        var options = MeasureOptions(binary: URL(fileURLWithPath: ".build/release/crowd-control-helper"))
        var remaining = arguments[...]
        while let argument = remaining.popFirst() {
            switch argument {
            case "--binary": options.binary = URL(fileURLWithPath: remaining.popFirst() ?? "")
            case "--runs": options.runs = Int(remaining.popFirst() ?? "") ?? options.runs
            case "--capture-runs": options.captureRuns = Int(remaining.popFirst() ?? "") ?? options.captureRuns
            case "--out": options.output = URL(fileURLWithPath: remaining.popFirst() ?? "")
            case "--data-dir":
                options.dataDirectory = URL(fileURLWithPath: remaining.popFirst() ?? "", isDirectory: true)
            case "--voice-processing": options.voiceProcessing = remaining.popFirst() == "on"
            case "--ducking-level": options.duckingLevel = remaining.popFirst() ?? options.duckingLevel
            case "--advanced-ducking": options.advancedDucking = remaining.popFirst() != "off"
            case "--seconds": options.seconds = Double(remaining.popFirst() ?? "") ?? options.seconds
            case "--play": options.play = URL(fileURLWithPath: remaining.popFirst() ?? "")
            case "--capture-file": options.captureFile = URL(fileURLWithPath: remaining.popFirst() ?? "")
            case "--frames-out": options.framesOutput = URL(fileURLWithPath: remaining.popFirst() ?? "")
            default:
                FileHandle.standardError.write(Data("unknown argument \(argument)\n".utf8))
                exit(64)
            }
        }
        return options
    }
}

func summary(_ values: [Double]) -> JSONValue {
    let sorted = values.sorted()
    guard !sorted.isEmpty else { return .null }
    let middle = sorted.count / 2
    let median = sorted.count % 2 == 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle]
    return [
        "count": .number(sorted.count),
        "min": .number(sorted.first!),
        "median": .number(median),
        "max": .number(sorted.last!),
        "values": .array(values.map(JSONValue.number)),
    ]
}
