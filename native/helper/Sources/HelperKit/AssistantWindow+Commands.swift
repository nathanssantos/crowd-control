import AppKit
import Foundation
import HelperProtocol
import WebKit

struct FrameRequest {
    let x: Double?
    let y: Double?
    let width: Double?
    let height: Double?
}

extension AssistantWindowController {
    static func widgetSize(_ diameter: CGFloat) -> NSSize {
        NSSize(width: diameter, height: diameter)
    }

    static func diameter(_ side: CGFloat) -> CGFloat {
        min(maximumWidgetDiameter, max(minimumWidgetDiameter, side))
    }

    static func edgeProbes(of frame: NSRect, inset: CGFloat) -> [NSPoint] {
        let band = frame.insetBy(dx: inset, dy: inset)
        return (0..<edgeProbesPerSide).flatMap { index -> [NSPoint] in
            let along = (CGFloat(index) + 0.5) / CGFloat(edgeProbesPerSide)
            let x = band.minX + band.width * along
            let y = band.minY + band.height * along
            return [
                NSPoint(x: x, y: band.minY), NSPoint(x: x, y: band.maxY), NSPoint(x: band.minX, y: y),
                NSPoint(x: band.maxX, y: y),
            ]
        }
    }

    static func squared(_ frame: NSRect) -> NSRect {
        let side = diameter(min(frame.width, frame.height))
        return NSRect(x: frame.maxX - side, y: frame.minY, width: side, height: side)
    }

    static func restoredWidget(_ frame: NSRect) -> NSRect {
        let neverChosen = frame.width == previousDefaultWidgetDiameter && frame.height == previousDefaultWidgetDiameter
        guard neverChosen else { return squared(frame) }
        return NSRect(
            x: frame.maxX - defaultWidgetDiameter, y: frame.minY, width: defaultWidgetDiameter,
            height: defaultWidgetDiameter)
    }

    static func resized(_ frame: NSRect, by step: CGFloat) -> NSRect {
        squared(NSRect(x: frame.minX - step, y: frame.minY, width: frame.width + step, height: frame.height + step))
    }

    func setFrame(_ request: FrameRequest) {
        var frame = storedFrame(of: active)
        if mode == .widget {
            if let side = request.width ?? request.height {
                let diameter = AssistantWindowController.diameter(side)
                frame.size = AssistantWindowController.widgetSize(diameter)
            }
        } else {
            if let width = request.width { frame.size.width = max(AssistantWindowController.minimumSize.width, width) }
            if let height = request.height {
                frame.size.height = max(AssistantWindowController.minimumSize.height, height)
            }
        }
        if let x = request.x { frame.origin.x = x }
        if let y = request.y { frame.origin.y = y }
        frames[mode] = frame
        applyFrame(frame, to: active)
        scheduleSave()
        changed()
    }

    func setMode(_ next: WindowMode) {
        guard next != mode else { return }
        frames[mode] = storedFrame(of: active)
        active.orderOut(nil)
        webView.removeFromSuperview()
        glass.removeFromSuperview()
        mode = next
        attachContent()
        applyFrame(frames[next] ?? defaultFrame(for: next), to: active)
        applyLevel()
        if !offscreen {
            NSApp.setActivationPolicy(next == .window ? .regular : .accessory)
        }
        if visible { present() }
        scheduleSave()
        changed()
    }

    func setInteractive(_ value: Bool) {
        interactive = value
        applyMouse()
        changed()
    }

    func setMenu(_ items: [WindowMenuItem]) {
        menuItems = items
        changed()
    }

    func perform(_ action: WindowAction) -> JSONValue {
        switch action {
        case .maximize:
            setMode(.window)
            let target = (window.screen ?? NSScreen.main)?.visibleFrame ?? window.frame
            if offscreen {
                frames[.window] = target
                applyFrame(target, to: window)
            } else if !window.isZoomed {
                window.zoom(nil)
            }
        case .fullScreen:
            guard !offscreen else { return ["performed": false, "reason": "offscreenTestMode"] }
            setMode(.window)
            if !fullScreen { window.toggleFullScreen(nil) }
        case .compact:
            if fullScreen, !offscreen {
                pendingCompact = true
                window.toggleFullScreen(nil)
            } else {
                setMode(.widget)
            }
        case .larger, .smaller:
            guard mode == .widget else { return ["performed": false, "reason": "notCompact", "state": state()] }
            let step =
                action == .larger
                ? AssistantWindowController.widgetDiameterStep : -AssistantWindowController.widgetDiameterStep
            let frame = AssistantWindowController.resized(storedFrame(of: widget), by: step)
            frames[.widget] = frame
            applyFrame(frame, to: widget)
            scheduleSave()
        case .toggleAlwaysOnTop:
            alwaysOnTop.toggle()
            applyLevel()
            scheduleSave()
        case .hide:
            hide()
        }
        changed()
        return ["performed": true, "state": state()]
    }

    func select(menuItem id: String, requireEnabled: Bool) throws {
        guard let item = WindowMenuItem.find(id, in: menuItems) else {
            throw ControlFailure(code: ErrorCode.windowMenuItemUnknown, message: "The menu has no item '\(id)'.")
        }
        guard item.enabled || !requireEnabled else {
            throw ControlFailure(code: ErrorCode.windowMenuItemDisabled, message: "The item '\(id)' is disabled.")
        }
        handleSelection(id)
    }

    func evaluate(_ script: String, completion: @escaping (Result<JSONValue, ControlFailure>) -> Void) {
        webView.evaluateJavaScript(script) { value, error in
            if let error {
                return completion(
                    .failure(ControlFailure(code: ErrorCode.windowScriptFailed, message: error.localizedDescription)))
            }
            completion(.success(["result": .optional(value.map { String(describing: $0) })]))
        }
    }

    func state() -> JSONValue {
        let frame = storedFrame(of: active)
        return [
            "visible": .bool(visible),
            "onScreen": .bool(active.isVisible),
            "seen": .bool(seen),
            "mode": .string(mode.rawValue),
            "frame": [
                "x": .number(Double(frame.origin.x)),
                "y": .number(Double(frame.origin.y)),
                "width": .number(Double(frame.width)),
                "height": .number(Double(frame.height)),
            ],
            "interactive": .bool(interactive),
            "alwaysOnTop": .bool(alwaysOnTop),
            "fullScreen": .bool(fullScreen),
            "url": .optional(currentURL?.absoluteString),
            "offscreen": .bool(offscreen),
            "menu": .array(menuItems.map(\.json)),
        ]
    }

    func handleSelection(_ id: String) {
        onMenuSelected?(id)
        if let action = WindowAction(rawValue: id) { _ = perform(action) }
    }

    @objc func menuItemChosen(_ sender: NSMenuItem) {
        guard let id = sender.representedObject as? String else { return }
        handleSelection(id)
    }

    func buildMenu() -> NSMenu {
        let menu = NSMenu()
        menu.autoenablesItems = false
        for item in menuItems { menu.addItem(menuItem(item)) }
        return menu
    }

    func menuItem(_ item: WindowMenuItem) -> NSMenuItem {
        if item.separator { return .separator() }
        let menuItem = NSMenuItem(
            title: item.label, action: item.items.isEmpty ? #selector(menuItemChosen(_:)) : nil, keyEquivalent: "")
        menuItem.target = self
        menuItem.representedObject = item.id
        menuItem.isEnabled = item.enabled
        let checked = item.id == WindowAction.toggleAlwaysOnTop.rawValue ? alwaysOnTop : item.checked
        menuItem.state = checked ? .on : .off
        if !item.items.isEmpty {
            let submenu = NSMenu(title: item.label)
            submenu.autoenablesItems = false
            for child in item.items { submenu.addItem(self.menuItem(child)) }
            menuItem.submenu = submenu
        }
        return menuItem
    }
}
