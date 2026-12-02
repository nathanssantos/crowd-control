import Foundation
import HelperProtocol

let arguments = Array(CommandLine.arguments.dropFirst())
let subcommand = arguments.first.flatMap { $0.hasPrefix("--") ? nil : $0 } ?? "series"
let options = MeasureOptions.parse(
    subcommand == "series" && arguments.first != "series" ? arguments : Array(arguments.dropFirst()))
do {
    let report: JSONValue
    switch subcommand {
    case "series":
        report = [
            "date": .string(ISO8601DateFormatter().string(from: Date())),
            "os": .string(ProcessInfo.processInfo.operatingSystemVersionString),
            "playStop": try measureStopLatency(options),
            "captureDelay": try measureCaptureDelay(options),
            "microphoneUsers": try measureMicrophoneUsers(options),
            "band": try measureBand(options),
            "timeline": try measureTimeline(options),
        ]
    case "echo": report = try echoReturn(options)
    case "listen": report = try listenFor(options)
    case "stop": report = try stopOnSpeakers(options)
    case "wait-mic-user": report = try waitForOtherMicrophoneUser(options)
    case "loopback": report = try loopback(options)
    case "tone": report = try playLongTone(options)
    case "headset": report = try headsetProbe(options)
    case "start": report = try startProbe(options)
    case "spectrum": report = try spectrumOnDevices(options)
    case "spectrum-capture": report = try spectrumOfACaptureFile(options)
    case "window":
        let rig = try DeviceRig(binary: options.binary)
        defer { rig.close() }
        try checkTheCompactWindow(rig)
        report = ["checks": .array(rig.checks), "failures": .number(rig.failures)]
    case "devices":
        report = try devices(options)
        if report["failures"]?.intValue != 0 {
            FileHandle.standardError.write(Data("devices test failed\n".utf8))
            FileHandle.standardOutput.write(report.lineEncoded)
            exit(1)
        }
    default:
        FileHandle.standardError.write(Data("unknown subcommand \(subcommand)\n".utf8))
        exit(64)
    }
    let encoded = report.lineEncoded
    if let output = options.output { try encoded.write(to: output) }
    FileHandle.standardOutput.write(encoded)
} catch {
    FileHandle.standardError.write(Data("measure failed: \(error)\n".utf8))
    exit(1)
}
