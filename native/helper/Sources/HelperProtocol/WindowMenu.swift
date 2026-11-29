import Foundation

public enum WindowMode: String, Sendable {
    case widget
    case window
}

public enum WindowAction: String, CaseIterable, Sendable {
    case maximize = "window.maximize"
    case fullScreen = "window.fullScreen"
    case compact = "window.compact"
    case larger = "window.larger"
    case smaller = "window.smaller"
    case toggleAlwaysOnTop = "window.toggleAlwaysOnTop"
    case hide = "window.hide"
}

public struct WindowMenuItem: Equatable, Sendable {
    public let id: String?
    public let label: String
    public let enabled: Bool
    public let checked: Bool
    public let separator: Bool
    public let items: [WindowMenuItem]

    public init(
        id: String?, label: String, enabled: Bool = true, checked: Bool = false, separator: Bool = false,
        items: [WindowMenuItem] = []
    ) {
        self.id = id
        self.label = label
        self.enabled = enabled
        self.checked = checked
        self.separator = separator
        self.items = items
    }

    public static func separatorItem() -> WindowMenuItem {
        WindowMenuItem(id: nil, label: "", separator: true)
    }

    public static let fallback: [WindowMenuItem] = [
        WindowMenuItem(id: WindowAction.maximize.rawValue, label: "Maximizar"),
        WindowMenuItem(id: WindowAction.fullScreen.rawValue, label: "Tela cheia"),
        WindowMenuItem(id: WindowAction.compact.rawValue, label: "Tamanho compacto"),
        WindowMenuItem(id: WindowAction.larger.rawValue, label: "Maior"),
        WindowMenuItem(id: WindowAction.smaller.rawValue, label: "Menor"),
        WindowMenuItem(id: WindowAction.toggleAlwaysOnTop.rawValue, label: "Sempre na frente"),
        separatorItem(),
        WindowMenuItem(id: WindowAction.hide.rawValue, label: "Ocultar"),
    ]

    public struct ParseError: Error, Equatable, CustomStringConvertible {
        public let description: String
    }

    public static let maximumItems = 64
    public static let maximumLabelCharacters = 120

    public static func parseList(_ value: JSONValue?, depth: Int = 0) throws -> [WindowMenuItem] {
        guard let array = value?.arrayValue else { throw ParseError(description: "items must be a list") }
        guard array.count <= maximumItems else {
            throw ParseError(description: "a menu has at most \(maximumItems) items")
        }
        return try array.map { try parse($0, depth: depth) }
    }

    private static func parse(_ value: JSONValue, depth: Int) throws -> WindowMenuItem {
        guard value.objectValue != nil else { throw ParseError(description: "every item must be an object") }
        if value["separator"]?.boolValue == true { return separatorItem() }
        guard let label = value["label"]?.stringValue, !label.isEmpty, label.count <= maximumLabelCharacters else {
            throw ParseError(description: "every item needs a label of 1 to \(maximumLabelCharacters) characters")
        }
        let children: [WindowMenuItem]
        if let submenu = value["items"], !submenu.isNull {
            guard depth == 0 else { throw ParseError(description: "a submenu cannot have its own submenu") }
            children = try parseList(submenu, depth: 1)
        } else {
            children = []
        }
        let id = value["id"]?.stringValue
        guard id != nil || !children.isEmpty else {
            throw ParseError(description: "an item without a submenu needs an id")
        }
        return WindowMenuItem(
            id: id,
            label: label,
            enabled: value["enabled"]?.boolValue ?? true,
            checked: value["checked"]?.boolValue ?? false,
            items: children
        )
    }

    public var json: JSONValue {
        if separator { return ["separator": true] }
        var fields: [String: JSONValue] = [
            "label": .string(label),
            "enabled": .bool(enabled),
            "checked": .bool(checked),
        ]
        if let id { fields["id"] = .string(id) }
        if !items.isEmpty { fields["items"] = .array(items.map(\.json)) }
        return .object(fields)
    }

    public static func find(_ id: String, in items: [WindowMenuItem]) -> WindowMenuItem? {
        for item in items {
            if item.id == id { return item }
            if let found = find(id, in: item.items) { return found }
        }
        return nil
    }
}

public enum WindowURL {
    public static func withToken(_ url: URL, token: String?) -> URL? {
        guard var components = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
        components.fragment = token.map { "token=\($0)" }
        return components.url
    }

    public static func withoutFragment(_ url: URL) -> String {
        guard var components = URLComponents(url: url, resolvingAgainstBaseURL: false) else {
            return url.absoluteString
        }
        components.fragment = nil
        return components.url?.absoluteString ?? url.absoluteString
    }
}
