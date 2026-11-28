import Foundation

public struct AudioInputProcess: Hashable, Comparable, Sendable {
    public let pid: Int32
    public let bundleId: String?
    public let executable: String?

    public init(pid: Int32, bundleId: String?, executable: String?) {
        self.pid = pid
        self.bundleId = bundleId
        self.executable = executable
    }

    public static func < (lhs: AudioInputProcess, rhs: AudioInputProcess) -> Bool {
        lhs.pid < rhs.pid
    }

    public var json: JSONValue {
        ["pid": .number(pid), "bundleId": .optional(bundleId), "executable": .optional(executable)]
    }

    public init?(json: JSONValue) {
        guard let pid = json["pid"]?.intValue else { return nil }
        self.init(pid: Int32(pid), bundleId: json["bundleId"]?.stringValue, executable: json["executable"]?.stringValue)
    }

    public static func normalized(_ processes: [AudioInputProcess], excluding pid: Int32) -> [AudioInputProcess] {
        Array(Set(processes.filter { $0.pid != pid })).sorted()
    }
}
