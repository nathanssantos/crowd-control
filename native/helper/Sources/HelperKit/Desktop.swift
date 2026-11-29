import AppKit
import ApplicationServices
import CoreGraphics
import Foundation
import HelperProtocol
import UserNotifications

struct AppToOpen {
    let bundleId: String?
    let path: String?
    let name: String?
    let activate: Bool
}

final class Desktop {
    private let permissions: PermissionProbe

    init(permissions: PermissionProbe) {
        self.permissions = permissions
    }

    static let applicationFolders = [
        "/Applications", "/Applications/Utilities", "/System/Applications", "/System/Applications/Utilities",
        NSHomeDirectory() + "/Applications",
    ]

    static func folded(_ text: String) -> String {
        text.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil)
            .replacingOccurrences(of: ".app", with: "")
            .trimmingCharacters(in: .whitespaces)
    }

    static func applicationNamed(_ name: String) -> URL? {
        let wanted = folded(name)
        guard !wanted.isEmpty else { return nil }
        for folder in applicationFolders {
            let entries = (try? FileManager.default.contentsOfDirectory(atPath: folder)) ?? []
            for entry in entries where entry.hasSuffix(".app") {
                let path = (folder as NSString).appendingPathComponent(entry)
                if folded(entry) == wanted || folded(FileManager.default.displayName(atPath: path)) == wanted {
                    return URL(fileURLWithPath: path)
                }
            }
        }
        return nil
    }

    func openApp(_ app: AppToOpen, completion: @escaping (Result<JSONValue, ControlFailure>) -> Void) {
        let url: URL
        if let name = app.name {
            guard let found = Desktop.applicationNamed(name) else {
                return completion(
                    .failure(ControlFailure(code: ErrorCode.appNotFound, message: "No app named \(name).")))
            }
            url = found
        } else if let path = app.path {
            guard FileManager.default.fileExists(atPath: path) else {
                return completion(.failure(ControlFailure(code: ErrorCode.appNotFound, message: "No app at \(path).")))
            }
            url = URL(fileURLWithPath: path)
        } else if let bundleId = app.bundleId,
            let found = NSWorkspace.shared.urlForApplication(withBundleIdentifier: bundleId)
        {
            url = found
        } else {
            return completion(
                .failure(
                    ControlFailure(code: ErrorCode.appNotFound, message: "No app with bundle id \(app.bundleId ?? "").")
                ))
        }
        let configuration = NSWorkspace.OpenConfiguration()
        configuration.activates = app.activate
        NSWorkspace.shared.openApplication(at: url, configuration: configuration) { application, error in
            if let error {
                return completion(
                    .failure(ControlFailure(code: ErrorCode.appOpenFailed, message: error.localizedDescription)))
            }
            completion(.success(Desktop.describe(application)))
        }
    }

    func activateApp(bundleId: String?, pid: Int?) throws -> JSONValue {
        let application: NSRunningApplication?
        if let pid {
            application = NSRunningApplication(processIdentifier: pid_t(pid))
        } else if let bundleId {
            application = NSRunningApplication.runningApplications(withBundleIdentifier: bundleId).first
        } else {
            throw ControlFailure.missingParam("bundleId")
        }
        guard let application, !application.isTerminated else {
            throw ControlFailure(code: ErrorCode.appNotRunning, message: "The app is not running.")
        }
        let activated = application.activate(options: [])
        var description = Desktop.describe(application).objectValue ?? [:]
        description["activated"] = .bool(activated)
        return .object(description)
    }

    func frontmostApp() -> JSONValue {
        Desktop.describe(NSWorkspace.shared.frontmostApplication)
    }

    func listWindows(allLayers: Bool = false) -> JSONValue {
        let windows = Desktop.onScreenWindows(allLayers: allLayers).map { window -> JSONValue in
            [
                "windowId": .number(window.id),
                "layer": .number(window.layer),
                "pid": .number(window.pid),
                "app": .optional(window.owner),
                "bundleId": .optional(NSRunningApplication(processIdentifier: window.pid)?.bundleIdentifier),
                "title": .optional(window.title),
                "bounds": [
                    "x": .number(Double(window.bounds.origin.x)),
                    "y": .number(Double(window.bounds.origin.y)),
                    "width": .number(Double(window.bounds.width)),
                    "height": .number(Double(window.bounds.height)),
                ],
            ]
        }
        return [
            "windows": .array(windows), "titlesNeed": .string(Permission.screenRecording.rawValue),
            "screenRecording": .string(permissions.screenRecording()),
        ]
    }

    func focusWindow(id: Int) throws -> JSONValue {
        guard let window = Desktop.onScreenWindows().first(where: { $0.id == id }) else {
            throw ControlFailure(code: ErrorCode.windowNotFound, message: "No on-screen window with id \(id).")
        }
        guard permissions.isGranted(.accessibility) else { throw ControlFailure.permissionMissing(.accessibility) }
        let application = AXUIElementCreateApplication(window.pid)
        var value: CFTypeRef?
        guard AXUIElementCopyAttributeValue(application, kAXWindowsAttribute as CFString, &value) == .success,
            let elements = value as? [AXUIElement]
        else {
            throw ControlFailure(
                code: ErrorCode.windowFocusFailed, message: "The app does not list its windows to accessibility.")
        }
        guard
            let element = elements.first(where: {
                Desktop.frame(of: $0).map { Desktop.sameFrame($0, window.bounds) } ?? false
            })
                ?? elements.first(where: { window.title != nil && Desktop.title(of: $0) == window.title })
        else {
            throw ControlFailure(
                code: ErrorCode.windowFocusFailed, message: "The window was not found through accessibility.")
        }
        let raised = AXUIElementPerformAction(element, kAXRaiseAction as CFString)
        AXUIElementSetAttributeValue(element, kAXMainAttribute as CFString, kCFBooleanTrue)
        let activated = NSRunningApplication(processIdentifier: window.pid)?.activate(options: []) ?? false
        return ["windowId": .number(id), "raised": .bool(raised == .success), "activated": .bool(activated)]
    }

    func showNotification(
        title: String, body: String, completion: @escaping (Result<JSONValue, ControlFailure>) -> Void
    ) {
        if permissions.denyAll { return completion(.failure(ControlFailure.permissionMissing(.notifications))) }
        guard permissions.runsInsideBundle else {
            return completion(
                .failure(
                    ControlFailure(
                        code: ErrorCode.notificationUnavailable,
                        message: "Notifications need the helper to run from its app bundle.")))
        }
        let center = UNUserNotificationCenter.current()
        center.getNotificationSettings { settings in
            guard [.authorized, .provisional].contains(settings.authorizationStatus) else {
                return completion(.failure(ControlFailure.permissionMissing(.notifications)))
            }
            let content = UNMutableNotificationContent()
            content.title = title
            content.body = body
            let identifier = UUID().uuidString
            center.add(UNNotificationRequest(identifier: identifier, content: content, trigger: nil)) { error in
                if let error {
                    return completion(
                        .failure(
                            ControlFailure(code: ErrorCode.notificationFailed, message: error.localizedDescription)))
                }
                completion(.success(["notificationId": .string(identifier)]))
            }
        }
    }

    private struct WindowInfo {
        let id: Int
        let layer: Int
        let pid: pid_t
        let owner: String?
        let title: String?
        let bounds: CGRect
    }

    private static func onScreenWindows(allLayers: Bool = false) -> [WindowInfo] {
        guard
            let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
                as? [[String: Any]]
        else {
            return []
        }
        return list.compactMap { entry in
            let layer = entry[kCGWindowLayer as String] as? Int ?? 0
            guard allLayers || layer == 0,
                let id = entry[kCGWindowNumber as String] as? Int,
                let pid = entry[kCGWindowOwnerPID as String] as? Int
            else { return nil }
            let boundsDictionary = entry[kCGWindowBounds as String] as? NSDictionary
            let bounds = boundsDictionary.flatMap { CGRect(dictionaryRepresentation: $0) } ?? .zero
            let title = (entry[kCGWindowName as String] as? String).flatMap { $0.isEmpty ? nil : $0 }
            return WindowInfo(
                id: id, layer: layer, pid: pid_t(pid), owner: entry[kCGWindowOwnerName as String] as? String,
                title: title, bounds: bounds)
        }
    }

    private static func frame(of element: AXUIElement) -> CGRect? {
        var positionValue: CFTypeRef?
        var sizeValue: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, kAXPositionAttribute as CFString, &positionValue) == .success,
            AXUIElementCopyAttributeValue(element, kAXSizeAttribute as CFString, &sizeValue) == .success,
            let positionValue, let sizeValue,
            CFGetTypeID(positionValue) == AXValueGetTypeID(),
            CFGetTypeID(sizeValue) == AXValueGetTypeID()
        else { return nil }
        var position = CGPoint.zero
        var size = CGSize.zero
        guard AXValueGetValue(unsafeBitCast(positionValue, to: AXValue.self), .cgPoint, &position),
            AXValueGetValue(unsafeBitCast(sizeValue, to: AXValue.self), .cgSize, &size)
        else { return nil }
        return CGRect(origin: position, size: size)
    }

    private static func title(of element: AXUIElement) -> String? {
        var value: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, kAXTitleAttribute as CFString, &value) == .success else {
            return nil
        }
        return value as? String
    }

    private static func sameFrame(_ left: CGRect, _ right: CGRect) -> Bool {
        abs(left.minX - right.minX) <= 1 && abs(left.minY - right.minY) <= 1
            && abs(left.width - right.width) <= 1 && abs(left.height - right.height) <= 1
    }

    static func describe(_ application: NSRunningApplication?) -> JSONValue {
        guard let application else { return .null }
        return [
            "pid": .number(application.processIdentifier),
            "bundleId": .optional(application.bundleIdentifier),
            "name": .optional(application.localizedName),
            "executable": .optional(application.executableURL?.path),
            "active": .bool(application.isActive),
        ]
    }
}
