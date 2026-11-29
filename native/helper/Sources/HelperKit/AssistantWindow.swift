import AppKit
import Foundation
import HelperProtocol
import WebKit

protocol WindowDragTarget: AnyObject {
    var windowDragAllowed: Bool { get }
    func windowDragBegan() -> NSPoint
    func windowDragMoved(to origin: NSPoint)
    func windowDragEnded(moved: Bool)
}

struct PageLayout: Equatable {
    var dragAreas: [CGRect] = []
    var controls: [CGRect] = []

    func pressMovesWindow(at point: CGPoint) -> Bool {
        dragAreas.contains { $0.contains(point) } && !controls.contains { $0.contains(point) }
    }

    static func rectangles(_ value: Any?) -> [CGRect] {
        (value as? [[Double]] ?? []).compactMap { values in
            values.count == 4 ? CGRect(x: values[0], y: values[1], width: values[2], height: values[3]) : nil
        }
    }

    init() {}

    init(message body: Any) {
        let fields = body as? [String: Any] ?? [:]
        dragAreas = PageLayout.rectangles(fields["drag"])
        controls = PageLayout.rectangles(fields["controls"])
    }
}

final class AssistantWebView: WKWebView {
    var menuProvider: (() -> NSMenu)?
    var layout = PageLayout()
    weak var dragTarget: WindowDragTarget?
    private(set) var lastPressReachedPage = false
    private var hoverArea: NSTrackingArea?

    static let dragThreshold: CGFloat = 3
    static let releaseCheckSeconds = 0.1

    static let hoverOptions: NSTrackingArea.Options = [
        .activeAlways, .mouseMoved, .mouseEnteredAndExited, .inVisibleRect,
    ]

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        updateTrackingAreas()
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let hoverArea { removeTrackingArea(hoverArea) }
        let area = NSTrackingArea(rect: .zero, options: AssistantWebView.hoverOptions, owner: self, userInfo: nil)
        addTrackingArea(area)
        hoverArea = area
    }

    var tracksHoverWhenInactive: Bool {
        trackingAreas.contains {
            $0.owner === self && $0.options.contains(.activeAlways) && $0.options.contains(.mouseMoved)
        }
    }

    func pagePoint(_ event: NSEvent) -> CGPoint {
        let point = convert(event.locationInWindow, from: nil)
        return CGPoint(x: point.x, y: isFlipped ? point.y : bounds.height - point.y)
    }

    static func screenOffset(of event: NSEvent, from start: CGPoint) -> CGVector {
        guard let now = event.cgEvent?.location else { return .zero }
        return CGVector(dx: now.x - start.x, dy: start.y - now.y)
    }

    override func mouseDown(with event: NSEvent) {
        lastPressReachedPage = false
        guard let target = dragTarget, target.windowDragAllowed, layout.pressMovesWindow(at: pagePoint(event)) else {
            lastPressReachedPage = true
            return super.mouseDown(with: event)
        }
        guard let start = event.cgEvent?.location else {
            lastPressReachedPage = true
            return super.mouseDown(with: event)
        }
        let origin = target.windowDragBegan()
        var moved = false
        while true {
            let deadline = Date(timeIntervalSinceNow: AssistantWebView.releaseCheckSeconds)
            guard
                let next = NSApp.nextEvent(
                    matching: [.leftMouseDragged, .leftMouseUp], until: deadline, inMode: .eventTracking, dequeue: true)
            else {
                if NSEvent.pressedMouseButtons & 1 == 1 { continue }
                target.windowDragEnded(moved: moved)
                if !moved {
                    lastPressReachedPage = true
                    super.mouseDown(with: event)
                }
                return
            }
            let offset = AssistantWebView.screenOffset(of: next, from: start)
            if !moved, hypot(offset.dx, offset.dy) >= AssistantWebView.dragThreshold { moved = true }
            if moved { target.windowDragMoved(to: NSPoint(x: origin.x + offset.dx, y: origin.y + offset.dy)) }
            guard next.type == .leftMouseUp else { continue }
            target.windowDragEnded(moved: moved)
            if !moved {
                lastPressReachedPage = true
                super.mouseDown(with: event)
                super.mouseUp(with: next)
            }
            return
        }
    }

    override func mouseMoved(with event: NSEvent) {
        guard window?.isKeyWindow == false else { return super.mouseMoved(with: event) }
        let point = convert(event.locationInWindow, from: nil)
        let top = isFlipped ? point.y : bounds.height - point.y
        evaluateJavaScript("window.\(WindowPageScript.hoverFunction)?.(\(Double(point.x)), \(Double(top)))")
    }

    override func mouseExited(with event: NSEvent) {
        guard window?.isKeyWindow == false else { return super.mouseExited(with: event) }
        evaluateJavaScript("window.\(WindowPageScript.hoverFunction)?.(null, null)")
    }

    override func willOpenMenu(_ menu: NSMenu, with event: NSEvent) {
        guard let provided = menuProvider?() else { return }
        menu.removeAllItems()
        for item in provided.items {
            provided.removeItem(item)
            menu.addItem(item)
        }
    }
}

final class GlassView: NSVisualEffectView {
    var circular = false {
        didSet { needsLayout = true }
    }

    override func layout() {
        super.layout()
        maskImage = circular ? GlassView.circleMask(size: bounds.size) : nil
    }

    static func circleMask(size: NSSize) -> NSImage {
        NSImage(size: size, flipped: false) { rect in
            NSColor.black.setFill()
            NSBezierPath(ovalIn: rect).fill()
            return true
        }
    }
}

final class WidgetContent: NSView {
    var circular = true {
        didSet { needsLayout = true }
    }

    var clipsPage = true {
        didSet { needsLayout = true }
    }

    override func layout() {
        super.layout()
        let clipping = circular && clipsPage
        layer?.cornerRadius = clipping ? min(bounds.width, bounds.height) / 2 : 0
        layer?.masksToBounds = clipping
    }

    func insideShape(_ point: NSPoint) -> Bool {
        guard circular else { return bounds.contains(point) }
        let radius = min(bounds.width, bounds.height) / 2
        return hypot(point.x - bounds.midX, point.y - bounds.midY) <= radius
    }

    override func hitTest(_ point: NSPoint) -> NSView? {
        guard insideShape(convert(point, from: superview)) else { return nil }
        return super.hitTest(point)
    }
}

final class WidgetPanel: NSPanel {
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}

final class ScriptMessageRelay: NSObject, WKScriptMessageHandler {
    var received: ((Any) -> Void)?

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        received?(message.body)
    }
}

enum WindowPageScript {
    static let layoutMessage = "windowLayout"
    static let dragAttribute = "data-window-drag"
    static let noDragAttribute = "data-window-no-drag"
    static let hoverAttribute = "data-window-hover"
    static let hoverFunction = "__crowdControlHover"
    static let source = """
        (() => {
          const controls = 'button, a, input, textarea, select, [contenteditable], [\(noDragAttribute)]';
          const box = (element) => {
            const rect = element.getBoundingClientRect();
            return [rect.left, rect.top, rect.width, rect.height];
          };
          let pending = false;
          const report = () => {
            pending = false;
            const drag = [...document.querySelectorAll('[\(dragAttribute)]')].map(box);
            const inside = [...document.querySelectorAll(controls)].filter((element) => element.closest('[\(dragAttribute)]'));
            const found = inside.map(box).filter((rect) => rect[2] > 0 && rect[3] > 0);
            window.webkit?.messageHandlers?.\(layoutMessage)?.postMessage({ drag, controls: found });
          };
          const schedule = () => {
            if (pending) return;
            pending = true;
            queueMicrotask(report);
          };
          new MutationObserver(schedule).observe(document, { subtree: true, childList: true, attributes: true });
          window.addEventListener('resize', schedule);
          window.addEventListener('load', schedule);
          schedule();
        })();
        (() => {
          let current = null;
          const fire = (target, type, related, x, y, bubbles) => {
            const Kind = type.startsWith('pointer') ? PointerEvent : MouseEvent;
            target.dispatchEvent(new Kind(type, {
              bubbles, cancelable: bubbles, composed: true, clientX: x ?? 0, clientY: y ?? 0,
              relatedTarget: related, pointerType: 'mouse', isPrimary: true, view: window,
            }));
          };
          const chain = (element) => {
            const list = [];
            for (let at = element; at; at = at.parentElement) list.push(at);
            return list;
          };
          window.\(hoverFunction) = (x, y) => {
            const next = x === null ? null : document.elementFromPoint(x, y);
            if (next !== current) {
              const leaving = current ? chain(current).filter((each) => !next || !each.contains(next)) : [];
              const entering = next ? chain(next).filter((each) => !current || !each.contains(current)).reverse() : [];
              if (current) {
                current.removeAttribute('\(hoverAttribute)');
                fire(current, 'pointerout', next, x, y, true);
                fire(current, 'mouseout', next, x, y, true);
                for (const each of leaving) {
                  fire(each, 'pointerleave', next, x, y, false);
                  fire(each, 'mouseleave', next, x, y, false);
                }
              }
              if (next) {
                next.setAttribute('\(hoverAttribute)', '');
                fire(next, 'pointerover', current, x, y, true);
                fire(next, 'mouseover', current, x, y, true);
                for (const each of entering) {
                  fire(each, 'pointerenter', current, x, y, false);
                  fire(each, 'mouseenter', current, x, y, false);
                }
              }
              current = next;
            }
            if (next) {
              fire(next, 'pointermove', null, x, y, true);
              fire(next, 'mousemove', null, x, y, true);
            }
          };
        })();
        """
}

struct StoredGlass: Codable, Equatable {
    var material: String
    var emphasized: Bool
    var state: String
    var alpha: Double
    var clipped: Bool

    static let standard = StoredGlass(
        material: GlassMaterial.hudWindow.rawValue, emphasized: false, state: GlassState.active.rawValue, alpha: 1,
        clipped: true)
}

enum GlassMaterial: String, CaseIterable {
    case hudWindow
    case popover
    case menu
    case sidebar
    case sheet
    case headerView
    case titlebar
    case toolTip
    case fullScreenUI
    case underWindowBackground

    var appKit: NSVisualEffectView.Material {
        switch self {
        case .hudWindow: return .hudWindow
        case .popover: return .popover
        case .menu: return .menu
        case .sidebar: return .sidebar
        case .sheet: return .sheet
        case .headerView: return .headerView
        case .titlebar: return .titlebar
        case .toolTip: return .toolTip
        case .fullScreenUI: return .fullScreenUI
        case .underWindowBackground: return .underWindowBackground
        }
    }
}

enum GlassState: String, CaseIterable {
    case active
    case inactive
    case followsWindow

    var appKit: NSVisualEffectView.State {
        switch self {
        case .active: return .active
        case .inactive: return .inactive
        case .followsWindow: return .followsWindowActiveState
        }
    }
}

struct StoredWindow: Codable {
    var mode: String
    var widget: [Double]?
    var window: [Double]?
    var alwaysOnTop: Bool
    var glass: StoredGlass?
}

final class AssistantWindowController: NSObject, NSWindowDelegate, WKNavigationDelegate, WindowDragTarget {
    static let defaultWidgetDiameter: CGFloat = 240
    static let minimumWidgetDiameter: CGFloat = 160
    static let maximumWidgetDiameter: CGFloat = 480
    static let previousDefaultWidgetDiameter: CGFloat = 168
    static let widgetDiameterStep: CGFloat = 40
    static let defaultWindowSize = NSSize(width: 960, height: 640)
    static let minimumSize = NSSize(width: 160, height: 60)
    static let saveDelaySeconds = 0.3
    static let offscreenOrigin = NSPoint(x: -20_000, y: -20_000)
    static let cornerProbeFraction: CGFloat = 0.06
    static let edgeProbesPerSide = 24
    static let edgeProbeInset: CGFloat = 2

    var onChange: ((JSONValue) -> Void)?
    var onMenuSelected: ((String) -> Void)?
    var onLoaded: ((String) -> Void)?

    private let storeURL: URL
    private let offscreen: Bool
    private let webView: AssistantWebView
    private let glass = GlassView()
    private let layoutRelay = ScriptMessageRelay()
    private let widget: WidgetPanel
    private let window: NSWindow
    private let widgetContainer = WidgetContent()
    private let windowContainer = NSView()
    private var mode: WindowMode = .widget
    private var visible = false
    private var interactive = true
    private var passThroughWasSet = false
    private var dragRequests = 0
    private var alwaysOnTop = true
    private var fullScreen = false
    private var menuItems = WindowMenuItem.fallback
    private var currentURL: URL?
    private var frames: [WindowMode: NSRect] = [:]
    private var pendingSave: DispatchWorkItem?
    private var pendingCompact = false
    private var glassChoice = StoredGlass.standard

    static let storeFileName = "window.json"

    init(storeURL: URL, offscreen: Bool) {
        self.storeURL = storeURL
        self.offscreen = offscreen
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        configuration.userContentController.addUserScript(
            WKUserScript(source: WindowPageScript.source, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        )
        configuration.userContentController.add(layoutRelay, name: WindowPageScript.layoutMessage)
        webView = AssistantWebView(frame: .zero, configuration: configuration)
        webView.setValue(false, forKey: "drawsBackground")
        widget = WidgetPanel(
            contentRect: NSRect(
                origin: .zero,
                size: AssistantWindowController.widgetSize(AssistantWindowController.defaultWidgetDiameter)),
            styleMask: [.borderless, .nonactivatingPanel, .resizable],
            backing: .buffered,
            defer: true
        )
        window = NSWindow(
            contentRect: NSRect(origin: .zero, size: AssistantWindowController.defaultWindowSize),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: true
        )
        super.init()
        configureWidget()
        configureWindow()
        webView.navigationDelegate = self
        webView.autoresizingMask = [.width, .height]
        webView.menuProvider = { [weak self] in self?.buildMenu() ?? NSMenu() }
        layoutRelay.received = { [weak self] body in self?.webView.layout = PageLayout(message: body) }
        webView.dragTarget = self
        restore()
    }

    private func configureWidget() {
        widget.isFloatingPanel = true
        widget.hidesOnDeactivate = false
        widget.becomesKeyOnlyIfNeeded = true
        widget.isOpaque = false
        widget.backgroundColor = .clear
        widget.hasShadow = true
        widget.acceptsMouseMovedEvents = true
        widget.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        widget.contentAspectRatio = NSSize(width: 1, height: 1)
        widget.minSize = AssistantWindowController.widgetSize(AssistantWindowController.minimumWidgetDiameter)
        widget.maxSize = AssistantWindowController.widgetSize(AssistantWindowController.maximumWidgetDiameter)
        widget.isReleasedWhenClosed = false
        widget.delegate = self
        widget.contentView = widgetContainer
        widgetContainer.wantsLayer = true
        widgetContainer.layer?.backgroundColor = NSColor.clear.cgColor
        glass.blendingMode = .behindWindow
        applyGlass(.standard)
        glass.circular = true
        glass.autoresizingMask = [.width, .height]
    }

    private func configureWindow() {
        window.title = Helper.name
        window.collectionBehavior = [.fullScreenPrimary, .managed]
        window.minSize = AssistantWindowController.minimumSize
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.contentView = windowContainer
    }

    private var active: NSWindow { mode == .widget ? widget : window }

    func show(url: URL, token: String?) throws {
        guard let target = WindowURL.withToken(url, token: token) else {
            throw ControlFailure.invalidParam("url", "is not a valid URL")
        }
        currentURL = URL(string: WindowURL.withoutFragment(url))
        if url.isFileURL {
            webView.loadFileURL(target, allowingReadAccessTo: url.deletingLastPathComponent())
        } else {
            webView.load(URLRequest(url: target))
        }
        visible = true
        present()
        changed()
    }

    func hide() {
        visible = false
        widget.orderOut(nil)
        window.orderOut(nil)
        changed()
    }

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

    func setFrame(x: Double?, y: Double?, width: Double?, height: Double?) {
        var frame = storedFrame(of: active)
        if mode == .widget {
            if let side = width ?? height {
                let diameter = AssistantWindowController.diameter(side)
                frame.size = AssistantWindowController.widgetSize(diameter)
            }
        } else {
            if let width { frame.size.width = max(AssistantWindowController.minimumSize.width, width) }
            if let height { frame.size.height = max(AssistantWindowController.minimumSize.height, height) }
        }
        if let x { frame.origin.x = x }
        if let y { frame.origin.y = y }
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

    private func handleSelection(_ id: String) {
        onMenuSelected?(id)
        if let action = WindowAction(rawValue: id) { _ = perform(action) }
    }

    @objc private func menuItemChosen(_ sender: NSMenuItem) {
        guard let id = sender.representedObject as? String else { return }
        handleSelection(id)
    }

    private func buildMenu() -> NSMenu {
        let menu = NSMenu()
        menu.autoenablesItems = false
        for item in menuItems { menu.addItem(menuItem(item)) }
        return menu
    }

    private func menuItem(_ item: WindowMenuItem) -> NSMenuItem {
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

    private func present() {
        let target = active
        if offscreen {
            target.alphaValue = 0
            target.ignoresMouseEvents = true
            if target.frame.origin != AssistantWindowController.offscreenOrigin, mode == .widget {
                target.setFrameOrigin(AssistantWindowController.offscreenOrigin)
            }
            target.orderBack(nil)
            return
        }
        target.alphaValue = 1
        if NSApp.isHidden { NSApp.unhideWithoutActivation() }
        if mode == .widget {
            widget.orderFrontRegardless()
            widget.invalidateShadow()
        } else {
            NSApp.activate()
            window.makeKeyAndOrderFront(nil)
        }
        applyMouse()
    }

    private func applyLevel() {
        widget.level = alwaysOnTop ? .floating : .normal
        window.level = alwaysOnTop && mode == .window && !fullScreen ? .floating : .normal
    }

    private func applyFrame(_ frame: NSRect, to target: NSWindow) {
        var placed = frame
        if offscreen, target === widget { placed.origin = AssistantWindowController.offscreenOrigin }
        target.setFrame(placed, display: false)
    }

    private func storedFrame(of target: NSWindow) -> NSRect {
        if offscreen, target === widget { return frames[.widget] ?? defaultFrame(for: .widget) }
        return target.frame
    }

    private func onAScreen(_ frame: NSRect, mode: WindowMode) -> NSRect {
        let center = NSPoint(x: frame.midX, y: frame.midY)
        guard !NSScreen.screens.contains(where: { $0.frame.contains(center) }) else { return frame }
        var placed = defaultFrame(for: mode)
        if mode == .widget {
            placed = NSRect(x: placed.maxX - frame.width, y: placed.minY, width: frame.width, height: frame.height)
        }
        return placed
    }

    private func defaultFrame(for mode: WindowMode) -> NSRect {
        let size =
            mode == .widget
            ? AssistantWindowController.widgetSize(AssistantWindowController.defaultWidgetDiameter)
            : AssistantWindowController.defaultWindowSize
        let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let origin =
            mode == .widget
            ? NSPoint(x: screen.maxX - size.width - 24, y: screen.minY + 24)
            : NSPoint(x: screen.midX - size.width / 2, y: screen.midY - size.height / 2)
        return NSRect(origin: origin, size: size)
    }

    private func applyMouse() {
        guard !offscreen else {
            widget.ignoresMouseEvents = true
            window.ignoresMouseEvents = true
            return
        }
        if !interactive {
            widget.ignoresMouseEvents = true
            passThroughWasSet = true
        } else if passThroughWasSet {
            widget.ignoresMouseEvents = false
        }
    }

    var windowDragAllowed: Bool { mode == .widget }

    func windowDragBegan() -> NSPoint {
        dragRequests += 1
        let frame = storedFrame(of: widget)
        frames[.widget] = frame
        return frame.origin
    }

    func windowDragMoved(to origin: NSPoint) {
        if offscreen {
            frames[.widget]?.origin = origin
        } else {
            widget.setFrameOrigin(origin)
        }
    }

    func windowDragEnded(moved: Bool) {
        guard moved else { return }
        frames[.widget] = storedFrame(of: widget)
        scheduleSave()
        changed()
    }

    private func attachContent() {
        if mode == .widget {
            glass.frame = widgetContainer.bounds
            widgetContainer.addSubview(glass)
            webView.frame = widgetContainer.bounds
            widgetContainer.addSubview(webView)
        } else {
            webView.frame = windowContainer.bounds
            windowContainer.addSubview(webView)
        }
    }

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
        let hitCenter =
            widgetContainer.superview == nil
            ? widgetContainer.hitTest(local)
            : widgetContainer.hitTest(widgetContainer.convert(local, to: widgetContainer.superview))
        let hitCorner =
            widgetContainer.superview == nil
            ? widgetContainer.hitTest(localCorner)
            : widgetContainer.hitTest(widgetContainer.convert(localCorner, to: widgetContainer.superview))
        let event = NSEvent.mouseEvent(
            with: .rightMouseDown, location: widgetContainer.convert(local, to: nil), modifierFlags: [],
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: widget.windowNumber, context: nil,
            eventNumber: 0, clickCount: 1, pressure: 1
        )
        var titles: [JSONValue] = []
        if let event {
            let menu = NSMenu()
            menu.addItem(withTitle: "Reload", action: nil, keyEquivalent: "")
            webView.willOpenMenu(menu, with: event)
            titles = menu.items.map { .string($0.isSeparatorItem ? "-" : $0.title) }
        }
        let windowNumber = widget.windowNumber
        func ownedShare(_ inset: CGFloat) -> Double {
            let probes = AssistantWindowController.edgeProbes(of: frame, inset: inset)
            let owned = probes.filter { NSWindow.windowNumber(at: $0, belowWindowWithWindowNumber: 0) == windowNumber }
                .count
            return Double(owned) / Double(probes.count)
        }
        return [
            "mode": .string(mode.rawValue),
            "windowUnderCenter": .bool(
                NSWindow.windowNumber(at: center, belowWindowWithWindowNumber: 0) == windowNumber),
            "windowUnderCorner": .bool(
                NSWindow.windowNumber(at: corner, belowWindowWithWindowNumber: 0) == windowNumber),
            "hitCenterIsPage": .bool(hitCenter?.isDescendant(of: webView) ?? false),
            "hitCornerIsNothing": .bool(hitCorner == nil),
            "ignoresMouseEvents": .bool(widget.ignoresMouseEvents),
            "canBecomeKey": .bool(widget.canBecomeKey),
            "acceptsFirstMouse": .bool(webView.acceptsFirstMouse(for: event)),
            "acceptsMouseMovedEvents": .bool(widget.acceptsMouseMovedEvents),
            "tracksHoverWhenInactive": .bool(webView.tracksHoverWhenInactive),
            "glass": glassJSON,
            "square": .bool(
                abs(frame.width - frame.height) < 0.5
                    && abs(storedFrame(of: widget).width - storedFrame(of: widget).height) < 0.5),
            "diameter": .number(Double(storedFrame(of: widget).width)),
            "hasShadow": .bool(widget.hasShadow),
            "edgeBand": [
                "insideOwnedShare": .number(ownedShare(AssistantWindowController.edgeProbeInset)),
                "outsideOwnedShare": .number(ownedShare(-AssistantWindowController.edgeProbeInset)),
            ],
            "menuForRightClick": .array(titles),
            "dragRequests": .number(Double(dragRequests)),
            "pageLayout": [
                "dragAreas": .number(webView.layout.dragAreas.count),
                "controls": .number(webView.layout.controls.count),
            ],
        ]
    }

    func setGlass(material: String?, emphasized: Bool?, state: String?, alpha: Double?, clipped: Bool?) throws
        -> JSONValue
    {
        var next = glassChoice
        if let material {
            guard GlassMaterial(rawValue: material) != nil else {
                throw ControlFailure.invalidParam(
                    "material", "must be one of \(GlassMaterial.allCases.map(\.rawValue).joined(separator: ", "))")
            }
            next.material = material
        }
        if let state {
            guard GlassState(rawValue: state) != nil else {
                throw ControlFailure.invalidParam(
                    "state", "must be one of \(GlassState.allCases.map(\.rawValue).joined(separator: ", "))")
            }
            next.state = state
        }
        if let alpha {
            guard (0...1).contains(alpha) else { throw ControlFailure.invalidParam("alpha", "must be 0 to 1") }
            next.alpha = alpha
        }
        if let emphasized { next.emphasized = emphasized }
        if let clipped { next.clipped = clipped }
        applyGlass(next)
        scheduleSave()
        changed()
        return ["glass": glassJSON]
    }

    private func applyGlass(_ choice: StoredGlass) {
        glassChoice = choice
        glass.material = (GlassMaterial(rawValue: choice.material) ?? .hudWindow).appKit
        glass.state = (GlassState(rawValue: choice.state) ?? .active).appKit
        glass.isEmphasized = choice.emphasized
        glass.alphaValue = CGFloat(choice.alpha)
        widgetContainer.clipsPage = choice.clipped
    }

    private var glassJSON: JSONValue {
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

    func replayDrag(fractionX: Double, fractionY: Double, dx: Double, dy: Double, steps: Int) throws -> JSONValue {
        guard mode == .widget else {
            throw ControlFailure(
                code: ErrorCode.invalidParam, message: "The drag is replayed on the compact window only.")
        }
        let bounds = webView.bounds
        let local = NSPoint(
            x: bounds.width * fractionX, y: bounds.height * (webView.isFlipped ? fractionY : 1 - fractionY))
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
        let still = dx == 0 && dy == 0
        let press = try event(.leftMouseDown, at: location, windowNumber: widget.windowNumber)
        if !still {
            for step in 1...steps {
                let share = Double(step) / Double(steps)
                NSApp.postEvent(
                    try event(
                        .leftMouseDragged, at: NSPoint(x: start.x + dx * share, y: start.y + dy * share),
                        windowNumber: 0), atStart: false)
            }
        }
        let release =
            still
            ? try event(.leftMouseUp, at: location, windowNumber: widget.windowNumber)
            : try event(.leftMouseUp, at: NSPoint(x: start.x + dx, y: start.y + dy), windowNumber: 0)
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
        if type == .mouseMoved {
            webView.mouseMoved(with: event)
        } else {
            active.sendEvent(event)
        }
    }

    private func restore() {
        guard let data = try? Data(contentsOf: storeURL),
            let stored = try? JSONDecoder().decode(StoredWindow.self, from: data)
        else {
            setUpContainer()
            return
        }
        alwaysOnTop = stored.alwaysOnTop
        if let glass = stored.glass { applyGlass(glass) }
        if let values = stored.widget, values.count == 4 {
            frames[.widget] = onAScreen(
                AssistantWindowController.restoredWidget(
                    NSRect(x: values[0], y: values[1], width: values[2], height: values[3])), mode: .widget)
        }
        if let values = stored.window, values.count == 4 {
            frames[.window] = onAScreen(
                NSRect(x: values[0], y: values[1], width: values[2], height: values[3]), mode: .window)
        }
        setUpContainer()
        if WindowMode(rawValue: stored.mode) == .window { setMode(.window) }
    }

    private func setUpContainer() {
        attachContent()
        applyFrame(frames[.widget] ?? defaultFrame(for: .widget), to: widget)
        applyFrame(frames[.window] ?? defaultFrame(for: .window), to: window)
        applyLevel()
    }

    private func scheduleSave() {
        pendingSave?.cancel()
        let work = DispatchWorkItem { [weak self] in self?.save() }
        pendingSave = work
        DispatchQueue.main.asyncAfter(deadline: .now() + AssistantWindowController.saveDelaySeconds, execute: work)
    }

    private func save() {
        frames[mode] = storedFrame(of: active)
        func values(_ frame: NSRect?) -> [Double]? {
            frame.map { [Double($0.origin.x), Double($0.origin.y), Double($0.width), Double($0.height)] }
        }
        let stored = StoredWindow(
            mode: mode.rawValue, widget: values(frames[.widget]), window: values(frames[.window]),
            alwaysOnTop: alwaysOnTop, glass: glassChoice)
        guard let data = try? JSONEncoder().encode(stored) else { return }
        try? FileManager.default.createDirectory(
            at: storeURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? data.write(to: storeURL, options: .atomic)
    }

    private func changed() {
        onChange?(state())
    }

    func windowDidMove(_ notification: Notification) {
        guard !offscreen || (notification.object as? NSWindow) !== widget else { return }
        scheduleSave()
        changed()
    }

    func windowDidResize(_ notification: Notification) {
        if (notification.object as? NSWindow) === widget { widget.invalidateShadow() }
        scheduleSave()
        changed()
    }

    func windowDidEnterFullScreen(_ notification: Notification) {
        fullScreen = true
        applyLevel()
        changed()
    }

    func windowDidExitFullScreen(_ notification: Notification) {
        fullScreen = false
        applyLevel()
        if pendingCompact {
            pendingCompact = false
            setMode(.widget)
        }
        changed()
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        hide()
        return false
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard let url = webView.url else { return }
        onLoaded?(WindowURL.withoutFragment(url))
    }

    func webView(
        _ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let target = navigationAction.request.url, let current = currentURL else {
            return decisionHandler(.cancel)
        }
        let sameOrigin = target.scheme == current.scheme && target.host == current.host && target.port == current.port
        let sameFile = target.isFileURL && current.isFileURL && target.path == current.path
        decisionHandler(sameOrigin && (!target.isFileURL || sameFile) ? .allow : .cancel)
    }
}
