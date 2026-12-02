import AppKit
import Foundation
import HelperProtocol
import WebKit

struct GlassChange {
    let material: String?
    let emphasized: Bool?
    let state: String?
    let alpha: Double?
    let clipped: Bool?
}

struct ReplayedDrag {
    let fractionX: Double
    let fractionY: Double
    let dx: Double
    let dy: Double
    let steps: Int
}

extension AssistantWindowController {
    func inspect() -> JSONValue {
        let frame = widget.frame
        let center = NSPoint(x: frame.midX, y: frame.midY)
        let corner = NSPoint(
            x: frame.minX + frame.width * AssistantWindowController.cornerProbeFraction,
            y: frame.minY + frame.height * AssistantWindowController.cornerProbeFraction
        )
        let local = NSPoint(x: widgetContainer.bounds.midX, y: widgetContainer.bounds.midY)
        let localCorner = NSPoint(
            x: widgetContainer.bounds.width * AssistantWindowController.cornerProbeFraction,
            y: widgetContainer.bounds.height * AssistantWindowController.cornerProbeFraction
        )
        let hitCenter = widgetHit(at: local)
        let hitCorner = widgetHit(at: localCorner)
        let event = rightClickEvent(at: local)
        let titles = menuTitles(for: event)
        return [
            "mode": .string(mode.rawValue),
            "windowUnderCenter": .bool(widgetIsUnder(center)),
            "windowUnderCorner": .bool(widgetIsUnder(corner)),
            "hitCenterIsPage": .bool(hitCenter?.isDescendant(of: webView) ?? false),
            "hitCornerIsNothing": .bool(hitCorner == nil),
            "ignoresMouseEvents": .bool(widget.ignoresMouseEvents),
            "canBecomeKey": .bool(widget.canBecomeKey),
            "isKey": .bool(widget.isKeyWindow),
            "editMenu": .array(editMenuEntries()),
            "acceptsFirstMouse": .bool(webView.acceptsFirstMouse(for: event)),
            "acceptsMouseMovedEvents": .bool(widget.acceptsMouseMovedEvents),
            "tracksHoverWhenInactive": .bool(webView.tracksHoverWhenInactive),
            "glass": glassJSON,
            "square": .bool(
                abs(frame.width - frame.height) < 0.5
                    && abs(storedFrame(of: widget).width - storedFrame(of: widget).height) < 0.5),
            "diameter": .number(Double(storedFrame(of: widget).width)),
            "hasShadow": .bool(widget.hasShadow),
            "spaces": [
                "widget": .array(AssistantWindowController.spacesBehavior(of: widget).map { .string($0) }),
                "window": .array(AssistantWindowController.spacesBehavior(of: window).map { .string($0) }),
            ],
            "edgeBand": [
                "insideOwnedShare": .number(ownedShare(of: frame, inset: AssistantWindowController.edgeProbeInset)),
                "outsideOwnedShare": .number(ownedShare(of: frame, inset: -AssistantWindowController.edgeProbeInset)),
            ],
            "menuForRightClick": .array(titles),
            "dragRequests": .number(Double(dragRequests)),
            "pageLayout": [
                "dragAreas": .number(webView.layout.dragAreas.count),
                "controls": .number(webView.layout.controls.count),
            ],
        ]
    }

    private func widgetHit(at point: NSPoint) -> NSView? {
        widgetContainer.superview == nil
            ? widgetContainer.hitTest(point)
            : widgetContainer.hitTest(widgetContainer.convert(point, to: widgetContainer.superview))
    }

    private func rightClickEvent(at local: NSPoint) -> NSEvent? {
        NSEvent.mouseEvent(
            with: .rightMouseDown, location: widgetContainer.convert(local, to: nil), modifierFlags: [],
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: widget.windowNumber, context: nil,
            eventNumber: 0, clickCount: 1, pressure: 1
        )
    }

    private func menuTitles(for event: NSEvent?) -> [JSONValue] {
        guard let event else { return [] }
        let menu = NSMenu()
        menu.addItem(withTitle: "Reload", action: nil, keyEquivalent: "")
        webView.willOpenMenu(menu, with: event)
        return menu.items.map { .string($0.isSeparatorItem ? "-" : $0.title) }
    }

    private func widgetIsUnder(_ point: NSPoint) -> Bool {
        NSWindow.windowNumber(at: point, belowWindowWithWindowNumber: 0) == widget.windowNumber
    }

    private func ownedShare(of frame: NSRect, inset: CGFloat) -> Double {
        let probes = AssistantWindowController.edgeProbes(of: frame, inset: inset)
        let owned = probes.filter { widgetIsUnder($0) }.count
        return Double(owned) / Double(probes.count)
    }

    func setGlass(_ change: GlassChange) throws -> JSONValue {
        var next = glassChoice
        if let material = change.material {
            guard GlassMaterial(rawValue: material) != nil else {
                throw ControlFailure.invalidParam(
                    "material", "must be one of \(GlassMaterial.allCases.map(\.rawValue).joined(separator: ", "))")
            }
            next.material = material
        }
        if let state = change.state {
            guard GlassState(rawValue: state) != nil else {
                throw ControlFailure.invalidParam(
                    "state", "must be one of \(GlassState.allCases.map(\.rawValue).joined(separator: ", "))")
            }
            next.state = state
        }
        if let alpha = change.alpha {
            guard (0...1).contains(alpha) else { throw ControlFailure.invalidParam("alpha", "must be 0 to 1") }
            next.alpha = alpha
        }
        if let emphasized = change.emphasized { next.emphasized = emphasized }
        if let clipped = change.clipped { next.clipped = clipped }
        applyGlass(next)
        scheduleSave()
        changed()
        return ["glass": glassJSON]
    }

    func applyGlass(_ choice: StoredGlass) {
        glassChoice = choice
        glass.material = (GlassMaterial(rawValue: choice.material) ?? .hudWindow).appKit
        glass.state = (GlassState(rawValue: choice.state) ?? .active).appKit
        glass.isEmphasized = choice.emphasized
        glass.alphaValue = CGFloat(choice.alpha)
        widgetContainer.clipsPage = choice.clipped
    }

    var glassJSON: JSONValue {
        [
            "present": .bool(glass.superview === widgetContainer),
            "behindWindow": .bool(glass.blendingMode == .behindWindow),
            "material": .string(glassChoice.material),
            "masked": .bool(glass.maskImage != nil),
            "belowPage": .bool(
                widgetContainer.subviews.firstIndex(of: glass).map {
                    $0 < (widgetContainer.subviews.firstIndex(of: webView) ?? 0)
                } ?? false),
            "emphasized": .bool(glass.isEmphasized),
            "state": .string(glassChoice.state),
            "alpha": .number(Double(glass.alphaValue)),
            "clipped": .bool(widgetContainer.clipsPage),
            "materials": .array(GlassMaterial.allCases.map { .string($0.rawValue) }),
        ]
    }

    func replayDrag(_ drag: ReplayedDrag) throws -> JSONValue {
        guard mode == .widget else {
            throw ControlFailure(
                code: ErrorCode.invalidParam, message: "The drag is replayed on the compact window only.")
        }
        let bounds = webView.bounds
        let local = NSPoint(
            x: bounds.width * drag.fractionX,
            y: bounds.height * (webView.isFlipped ? drag.fractionY : 1 - drag.fractionY))
        let location = webView.convert(local, to: nil)
        let start = widget.convertPoint(toScreen: location)
        func event(_ type: NSEvent.EventType, at point: NSPoint, windowNumber: Int) throws -> NSEvent {
            guard
                let built = NSEvent.mouseEvent(
                    with: type, location: point, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                    windowNumber: windowNumber, context: nil, eventNumber: 0, clickCount: 1,
                    pressure: type == .leftMouseUp ? 0 : 1
                )
            else { throw ControlFailure(code: ErrorCode.internalFailure, message: "The event could not be built.") }
            return built
        }
        let still = drag.dx == 0 && drag.dy == 0
        let press = try event(.leftMouseDown, at: location, windowNumber: widget.windowNumber)
        if !still {
            for step in 1...drag.steps {
                let share = Double(step) / Double(drag.steps)
                NSApp.postEvent(
                    try event(
                        .leftMouseDragged, at: NSPoint(x: start.x + drag.dx * share, y: start.y + drag.dy * share),
                        windowNumber: 0), atStart: false)
            }
        }
        let release =
            still
            ? try event(.leftMouseUp, at: location, windowNumber: widget.windowNumber)
            : try event(.leftMouseUp, at: NSPoint(x: start.x + drag.dx, y: start.y + drag.dy), windowNumber: 0)
        NSApp.postEvent(release, atStart: false)
        let before = storedFrame(of: widget).origin
        widget.sendEvent(press)
        let after = storedFrame(of: widget).origin
        return [
            "before": ["x": .number(Double(before.x)), "y": .number(Double(before.y))],
            "after": ["x": .number(Double(after.x)), "y": .number(Double(after.y))],
            "reachedPage": .bool(webView.lastPressReachedPage),
        ]
    }

    private func editMenuEntries() -> [JSONValue] {
        let edit = NSApp.mainMenu?.item(withTitle: EditMenu.title)?.submenu
        return (edit?.items ?? []).map { item in
            .string("\(item.title) ⌘\(item.keyEquivalent.uppercased()) \(item.action.map(NSStringFromSelector) ?? "-")")
        }
    }

    func sendCommandKey(_ key: String) throws {
        guard
            let event = NSEvent.keyEvent(
                with: .keyDown, location: .zero, modifierFlags: .command,
                timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: active.windowNumber, context: nil,
                characters: key, charactersIgnoringModifiers: key, isARepeat: false, keyCode: 0)
        else { throw ControlFailure(code: ErrorCode.internalFailure, message: "The key could not be built.") }
        NSApp.sendEvent(event)
    }

    func sendPointer(_ kind: String, fractionX: Double, fractionY: Double) throws {
        let bounds = webView.bounds
        let local = NSPoint(
            x: bounds.width * fractionX, y: bounds.height * (webView.isFlipped ? fractionY : 1 - fractionY))
        let location = webView.convert(local, to: nil)
        let types: [String: NSEvent.EventType] = [
            "moved": .mouseMoved, "down": .leftMouseDown, "up": .leftMouseUp, "rightDown": .rightMouseDown,
        ]
        guard let type = types[kind] else {
            throw ControlFailure.invalidParam("kind", "must be moved, down, up or rightDown")
        }
        guard
            let event = NSEvent.mouseEvent(
                with: type, location: location, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                windowNumber: active.windowNumber, context: nil, eventNumber: 0, clickCount: 1,
                pressure: type == .mouseMoved ? 0 : 1
            )
        else { throw ControlFailure(code: ErrorCode.internalFailure, message: "The event could not be built.") }
        if type == .leftMouseDown, mode == .window { takeTheKeyboardAsAClickWould() }
        if type == .mouseMoved {
            webView.mouseMoved(with: event)
        } else {
            active.sendEvent(event)
        }
    }

    func takeTheKeyboardAsAClickWould() {
        NSApp.activate(ignoringOtherApps: true)
        window.makeKeyAndOrderFront(nil)
    }

    func whenActiveIsKey(_ done: @escaping () -> Void) {
        let target = active
        guard !target.isKeyWindow, mode == .window else { return done() }
        keyWait.map(NotificationCenter.default.removeObserver)
        keyWait = NotificationCenter.default.addObserver(
            forName: NSWindow.didBecomeKeyNotification, object: target, queue: .main
        ) { [weak self] _ in
            self?.keyWait.map(NotificationCenter.default.removeObserver)
            self?.keyWait = nil
            done()
        }
    }
}
