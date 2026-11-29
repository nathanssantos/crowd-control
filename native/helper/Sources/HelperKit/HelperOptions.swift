import Foundation

public struct HelperOptions {
    public let dataDirectory: URL
    public let testMode: Bool
    public let captureFile: URL?
    public let playbackSink: URL?
    public let denyAllPermissions: Bool
    public let ownerPid: Int32?
    public let windowState: URL?

    public struct UsageError: Error, CustomStringConvertible {
        public let description: String
    }

    public static let usage = """
        usage: crowd-control-helper --data-dir <folder> [--owner-pid <pid>] [--window-state <file>]
               crowd-control-helper --data-dir <folder> --test-mode [--capture-file <wav>] [--playback-sink <wav>] [--deny-all-permissions] [--window-state <file>]
        """

    public static func parse(_ arguments: [String]) throws -> HelperOptions {
        var dataDirectory: URL?
        var testMode = false
        var captureFile: URL?
        var playbackSink: URL?
        var denyAllPermissions = false
        var ownerPid: Int32?
        var windowState: URL?
        var remaining = arguments[...]
        func value(for flag: String) throws -> String {
            guard let next = remaining.popFirst(), !next.hasPrefix("--") else {
                throw UsageError(description: "\(flag) needs a value\n\(usage)")
            }
            return next
        }
        while let argument = remaining.popFirst() {
            switch argument {
            case "--data-dir": dataDirectory = URL(fileURLWithPath: try value(for: argument), isDirectory: true)
            case "--test-mode": testMode = true
            case "--capture-file": captureFile = URL(fileURLWithPath: try value(for: argument))
            case "--playback-sink": playbackSink = URL(fileURLWithPath: try value(for: argument))
            case "--deny-all-permissions": denyAllPermissions = true
            case "--window-state": windowState = URL(fileURLWithPath: try value(for: argument))
            case "--owner-pid":
                guard let pid = Int32(try value(for: argument)), pid > 0 else {
                    throw UsageError(description: "--owner-pid needs a process id\n\(usage)")
                }
                ownerPid = pid
            default:
                if argument.hasPrefix("-psn_") { continue }
                throw UsageError(description: "unknown argument \(argument)\n\(usage)")
            }
        }
        guard let dataDirectory else { throw UsageError(description: "--data-dir is required\n\(usage)") }
        if !testMode, captureFile != nil || playbackSink != nil || denyAllPermissions {
            throw UsageError(
                description: "--capture-file, --playback-sink and --deny-all-permissions need --test-mode\n\(usage)")
        }
        return HelperOptions(
            dataDirectory: dataDirectory,
            testMode: testMode,
            captureFile: captureFile,
            playbackSink: playbackSink,
            denyAllPermissions: denyAllPermissions,
            ownerPid: ownerPid,
            windowState: windowState
        )
    }
}
