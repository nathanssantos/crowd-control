import Foundation

public struct LineFramer {
    public enum Output: Equatable {
        case line(Data)
        case overflow
    }

    public let maximumLineBytes: Int
    private var pending = Data()
    private var discardingUntilNewline = false

    public init(maximumLineBytes: Int = 1 << 20) {
        self.maximumLineBytes = maximumLineBytes
    }

    public mutating func append(_ data: Data) -> [Output] {
        var outputs: [Output] = []
        var remaining = data[...]
        while let newline = remaining.firstIndex(of: 0x0A) {
            let piece = remaining[remaining.startIndex..<newline]
            remaining = remaining[remaining.index(after: newline)...]
            if discardingUntilNewline {
                discardingUntilNewline = false
                pending.removeAll(keepingCapacity: true)
                continue
            }
            if pending.count + piece.count > maximumLineBytes {
                pending.removeAll(keepingCapacity: true)
                outputs.append(.overflow)
                continue
            }
            var line = pending + piece
            pending.removeAll(keepingCapacity: true)
            if line.last == 0x0D { line.removeLast() }
            if !line.isEmpty { outputs.append(.line(line)) }
        }
        if discardingUntilNewline { return outputs }
        pending.append(contentsOf: remaining)
        if pending.count > maximumLineBytes {
            pending.removeAll(keepingCapacity: true)
            discardingUntilNewline = true
            outputs.append(.overflow)
        }
        return outputs
    }
}
