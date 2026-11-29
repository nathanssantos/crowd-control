import Foundation

public struct HotkeySpec: Equatable, Sendable {
    public let key: String
    public let keyCode: UInt32
    public let modifiers: [String]
    public let carbonModifiers: UInt32

    public static let modifierMasks: [String: UInt32] = [
        "command": 0x0100,
        "shift": 0x0200,
        "option": 0x0800,
        "control": 0x1000,
    ]

    private static let modifiersThatFreeAKey: Set<String> = ["command", "option", "control"]

    public static let keyCodes: [String: UInt32] = {
        var codes: [String: UInt32] = [
            "a": 0x00, "s": 0x01, "d": 0x02, "f": 0x03, "h": 0x04, "g": 0x05, "z": 0x06, "x": 0x07,
            "c": 0x08, "v": 0x09, "b": 0x0B, "q": 0x0C, "w": 0x0D, "e": 0x0E, "r": 0x0F, "y": 0x10,
            "t": 0x11, "1": 0x12, "2": 0x13, "3": 0x14, "4": 0x15, "6": 0x16, "5": 0x17, "9": 0x19,
            "7": 0x1A, "8": 0x1C, "0": 0x1D, "o": 0x1F, "u": 0x20, "i": 0x22, "p": 0x23, "l": 0x25,
            "j": 0x26, "k": 0x28, "n": 0x2D, "m": 0x2E,
            "return": 0x24, "tab": 0x30, "space": 0x31, "escape": 0x35,
            "left": 0x7B, "right": 0x7C, "down": 0x7D, "up": 0x7E,
        ]
        let functionKeys: [UInt32] = [
            0x7A, 0x78, 0x63, 0x76, 0x60, 0x61, 0x62, 0x64, 0x65, 0x6D,
            0x67, 0x6F, 0x69, 0x6B, 0x71, 0x6A, 0x40, 0x4F, 0x50, 0x5A,
        ]
        for (index, code) in functionKeys.enumerated() { codes["f\(index + 1)"] = code }
        return codes
    }()

    public enum ParseError: Error, Equatable {
        case unknownKey(String)
        case unknownModifier(String)
        case needsModifier(String)
    }

    public static func parse(key: String, modifiers: [String]) throws -> HotkeySpec {
        let normalizedKey = key.lowercased()
        guard let code = keyCodes[normalizedKey] else { throw ParseError.unknownKey(key) }
        var mask: UInt32 = 0
        var normalizedModifiers = Set<String>()
        for modifier in modifiers {
            let normalized = modifier.lowercased()
            guard let bit = modifierMasks[normalized] else { throw ParseError.unknownModifier(modifier) }
            mask |= bit
            normalizedModifiers.insert(normalized)
        }
        let isFunctionKey = normalizedKey.hasPrefix("f") && normalizedKey.count > 1
        if !isFunctionKey, normalizedModifiers.isDisjoint(with: modifiersThatFreeAKey) {
            throw ParseError.needsModifier(key)
        }
        return HotkeySpec(
            key: normalizedKey, keyCode: code, modifiers: normalizedModifiers.sorted(), carbonModifiers: mask)
    }

    public var json: JSONValue {
        ["key": .string(key), "modifiers": .array(modifiers.map(JSONValue.string))]
    }
}
