import AppKit

final class DockReopen: NSObject, NSApplicationDelegate {
    var reopened: (() -> Void)?

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        reopened?()
        return false
    }
}
