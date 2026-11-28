import AppKit
import Foundation
import HelperProtocol
import WebKit

final class AssistantWebView: WKWebView {
    var menuProvider: (() -> NSMenu)?

    override func willOpenMenu(_ menu: NSMenu, with event: NSEvent) {
        guard let provided = menuProvider?() else { return }
        menu.removeAllItems()
        for item in provided.items {
            provided.removeItem(item)
            menu.addItem(item)
        }
    }
}

final class GripView: NSView {
    var band: CGFloat = 12
    var menuProvider: (() -> NSMenu)?

    override var mouseDownCanMoveWindow: Bool { true }

    override func hitTest(_ point: NSPoint) -> NSView? {
        let local = convert(point, from: superview)
        guard bounds.contains(local) else { return nil }
        return bounds.insetBy(dx: band, dy: band).contains(local) ? nil : self
    }

    override func rightMouseDown(with event: NSEvent) {
        guard let menu = menuProvider?() else { return }
        NSMenu.popUpContextMenu(menu, with: event, for: self)
    }
}

final class WidgetPanel: NSPanel {
    var acceptsKey = false

    override var canBecomeKey: Bool { acceptsKey }
    override var canBecomeMain: Bool { false }
}

struct StoredWindow: Codable {
    var mode: String
    var widget: [Double]?
    var window: [Double]?
    var alwaysOnTop: Bool
}

final class AssistantWindowController: NSObject, NSWindowDelegate, WKNavigationDelegate {
    static let defaultWidgetSize = NSSize(width: 360, height: 140)
    static let defaultWindowSize = NSSize(width: 960, height: 640)
    static let minimumSize = NSSize(width: 160, height: 60)
    static let gripBand: CGFloat = 12
    static let saveDelaySeconds = 0.3
    static let modifierPollSeconds = 0.1
    static let offscreenOrigin = NSPoint(x: -20_000, y: -20_000)

    var onChange: ((JSONValue) -> Void)?
    var onMenuSelected: ((String) -> Void)?
    var onLoaded: ((String) -> Void)?

    private let storeURL: URL
    private let offscreen: Bool
    private let webView: AssistantWebView
    private let grip = GripView()
    private let widget: WidgetPanel
    private let window: NSWindow
    private let widgetContainer = NSView()
    private let windowContainer = NSView()
    private var mode: WindowMode = .widget
    private var visible = false
    private var interactive = false
    private var alwaysOnTop = true
    private var fullScreen = false
    private var menuItems = WindowMenuItem.fallback
    private var currentURL: URL?
    private var frames: [WindowMode: NSRect] = [:]
    private var monitors: [Any] = []
    private var modifierPoll: Timer?
    private var pendingSave: DispatchWorkItem?
    private var pendingCompact = false

    init(dataDirectory: URL, offscreen: Bool) {
        storeURL = dataDirectory.appendingPathComponent("window.json")
        self.offscreen = offscreen
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        webView = AssistantWebView(frame: .zero, configuration: configuration)
        webView.setValue(false, forKey: "drawsBackground")
        widget = WidgetPanel(
            contentRect: NSRect(origin: .zero, size: AssistantWindowController.defaultWidgetSize),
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
        grip.band = AssistantWindowController.gripBand
        grip.autoresizingMask = [.width, .height]
        grip.menuProvider = webView.menuProvider
        restore()
    }

    private func configureWidget() {
        widget.isFloatingPanel = true
        widget.hidesOnDeactivate = false
        widget.becomesKeyOnlyIfNeeded = true
        widget.isOpaque = false
        widget.backgroundColor = .clear
        widget.hasShadow = false
        widget.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        widget.minSize = AssistantWindowController.minimumSize
        widget.isReleasedWhenClosed = false
        widget.delegate = self
        widget.contentView = widgetContainer
        widgetContainer.wantsLayer = true
        widgetContainer.layer?.backgroundColor = NSColor.clear.cgColor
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
        stopMonitoring()
        changed()
    }

    func setFrame(x: Double?, y: Double?, width: Double?, height: Double?) {
        var frame = active.frame
        if let width { frame.size.width = max(AssistantWindowController.minimumSize.width, width) }
        if let height { frame.size.height = max(AssistantWindowController.minimumSize.height, height) }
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
        grip.removeFromSuperview()
        mode = next
        let container = next == .widget ? widgetContainer : windowContainer
        webView.frame = container.bounds
        container.addSubview(webView)
        if next == .widget {
            grip.frame = container.bounds
            container.addSubview(grip)
        }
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
        updatePassThrough()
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
                return completion(.failure(ControlFailure(code: ErrorCode.windowScriptFailed, message: error.localizedDescription)))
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
        let menuItem = NSMenuItem(title: item.label, action: item.items.isEmpty ? #selector(menuItemChosen(_:)) : nil, keyEquivalent: "")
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
            startMonitoring()
        } else {
            NSApp.activate()
            window.makeKeyAndOrderFront(nil)
        }
        updatePassThrough()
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

    private func defaultFrame(for mode: WindowMode) -> NSRect {
        let size = mode == .widget ? AssistantWindowController.defaultWidgetSize : AssistantWindowController.defaultWindowSize
        let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let origin = mode == .widget
            ? NSPoint(x: screen.maxX - size.width - 24, y: screen.minY + 24)
            : NSPoint(x: screen.midX - size.width / 2, y: screen.midY - size.height / 2)
        return NSRect(origin: origin, size: size)
    }

    private func startMonitoring() {
        guard monitors.isEmpty, !offscreen else { return }
        let events: NSEvent.EventTypeMask = [.mouseMoved, .leftMouseDragged, .rightMouseDragged]
        if let global = NSEvent.addGlobalMonitorForEvents(matching: events, handler: { [weak self] _ in self?.updatePassThrough() }) {
            monitors.append(global)
        }
        if let local = NSEvent.addLocalMonitorForEvents(matching: events, handler: { [weak self] event in
            self?.updatePassThrough()
            return event
        }) {
            monitors.append(local)
        }
        let poll = Timer(timeInterval: AssistantWindowController.modifierPollSeconds, repeats: true) { [weak self] _ in
            self?.updatePassThrough()
        }
        RunLoop.main.add(poll, forMode: .common)
        modifierPoll = poll
    }

    private func stopMonitoring() {
        monitors.forEach(NSEvent.removeMonitor)
        monitors.removeAll()
        modifierPoll?.invalidate()
        modifierPoll = nil
    }

    private func updatePassThrough() {
        guard !offscreen else {
            widget.ignoresMouseEvents = true
            window.ignoresMouseEvents = true
            return
        }
        window.ignoresMouseEvents = false
        widget.acceptsKey = interactive
        guard !interactive else {
            widget.ignoresMouseEvents = false
            return
        }
        let pointer = NSEvent.mouseLocation
        let frame = widget.frame
        let inside = frame.contains(pointer)
        let onGrip = inside && !frame.insetBy(dx: AssistantWindowController.gripBand, dy: AssistantWindowController.gripBand).contains(pointer)
        let optionHeld = NSEvent.modifierFlags.contains(.option)
        widget.ignoresMouseEvents = !(onGrip || (inside && optionHeld))
    }

    private func restore() {
        guard let data = try? Data(contentsOf: storeURL), let stored = try? JSONDecoder().decode(StoredWindow.self, from: data) else {
            setUpContainer()
            return
        }
        alwaysOnTop = stored.alwaysOnTop
        if let values = stored.widget, values.count == 4 { frames[.widget] = NSRect(x: values[0], y: values[1], width: values[2], height: values[3]) }
        if let values = stored.window, values.count == 4 { frames[.window] = NSRect(x: values[0], y: values[1], width: values[2], height: values[3]) }
        setUpContainer()
        if WindowMode(rawValue: stored.mode) == .window { setMode(.window) }
    }

    private func setUpContainer() {
        webView.frame = widgetContainer.bounds
        widgetContainer.addSubview(webView)
        grip.frame = widgetContainer.bounds
        widgetContainer.addSubview(grip)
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
        let stored = StoredWindow(mode: mode.rawValue, widget: values(frames[.widget]), window: values(frames[.window]), alwaysOnTop: alwaysOnTop)
        guard let data = try? JSONEncoder().encode(stored) else { return }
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

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let target = navigationAction.request.url, let current = currentURL else { return decisionHandler(.cancel) }
        let sameOrigin = target.scheme == current.scheme && target.host == current.host && target.port == current.port
        let sameFile = target.isFileURL && current.isFileURL && target.path == current.path
        decisionHandler(sameOrigin && (!target.isFileURL || sameFile) ? .allow : .cancel)
    }
}
