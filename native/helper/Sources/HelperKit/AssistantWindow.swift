import AppKit
import Foundation
import HelperProtocol
import WebKit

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

    let storeURL: URL
    let offscreen: Bool
    let webView: AssistantWebView
    let glass = GlassView()
    let layoutRelay = ScriptMessageRelay()
    let widget: WidgetPanel
    let window: NSWindow
    let widgetContainer = WidgetContent()
    let windowContainer = NSView()
    var mode: WindowMode = .widget
    var visible = false
    var interactive = true
    var passThroughWasSet = false
    var dragRequests = 0
    var alwaysOnTop = true
    var fullScreen = false
    var menuItems = WindowMenuItem.fallback
    var currentURL: URL?
    var frames: [WindowMode: NSRect] = [:]
    var pendingSave: DispatchWorkItem?
    var pendingCompact = false
    var glassChoice = StoredGlass.standard
    var seenWhenLastTold = false
    var keyWait: NSObjectProtocol?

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
        webView.onPressReachedPage = { [weak self] in self?.takeKeyboard() }
        EditMenu.install()
        restore()
        observeWherePersonIs()
    }

    func configureWidget() {
        widget.isFloatingPanel = true
        widget.hidesOnDeactivate = false
        widget.becomesKeyOnlyIfNeeded = true
        widget.isOpaque = false
        widget.backgroundColor = .clear
        widget.hasShadow = true
        widget.acceptsMouseMovedEvents = true
        widget.collectionBehavior = AssistantWindowController.collectionBehavior(for: .widget)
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

    func configureWindow() {
        window.title = Helper.name
        window.collectionBehavior = AssistantWindowController.collectionBehavior(for: .window)
        window.minSize = AssistantWindowController.minimumSize
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.contentView = windowContainer
    }

    var active: NSWindow { mode == .widget ? widget : window }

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

    func restore() {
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

    func setUpContainer() {
        attachContent()
        applyFrame(frames[.widget] ?? defaultFrame(for: .widget), to: widget)
        applyFrame(frames[.window] ?? defaultFrame(for: .window), to: window)
        applyLevel()
    }

    func scheduleSave() {
        pendingSave?.cancel()
        let work = DispatchWorkItem { [weak self] in self?.save() }
        pendingSave = work
        DispatchQueue.main.asyncAfter(deadline: .now() + AssistantWindowController.saveDelaySeconds, execute: work)
    }

    func save() {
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

    func changed() {
        seenWhenLastTold = seen
        onChange?(state())
    }

    var seen: Bool {
        guard visible else { return false }
        return offscreen || active.occlusionState.contains(.visible)
    }

    func reopen() {
        guard currentURL != nil else { return }
        visible = true
        present()
        changed()
    }

    func takeKeyboard() {
        guard mode == .widget, visible else { return }
        widget.takesKeyboard = true
        widget.makeKey()
        widget.makeFirstResponder(webView)
    }

    func windowDidResignKey(_ notification: Notification) {
        guard (notification.object as? NSWindow) === widget else { return }
        widget.takesKeyboard = false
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

    func windowDidChangeOcclusionState(_ notification: Notification) {
        guard (notification.object as? NSWindow) === active, seen != seenWhenLastTold else { return }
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

extension AssistantWindowController {
    func present() {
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
            followPerson()
            widget.orderFrontRegardless()
            widget.invalidateShadow()
        } else {
            bringTheWindowToThePerson()
        }
        applyMouse()
    }

    func bringTheWindowToThePerson() {
        if window.isMiniaturized { window.deminiaturize(nil) }
        let elsewhere = !fullScreen && !window.isOnActiveSpace
        let kept = window.collectionBehavior
        if elsewhere { window.collectionBehavior = kept.union(.moveToActiveSpace) }
        NSApp.activate()
        window.makeKeyAndOrderFront(nil)
        if elsewhere { window.collectionBehavior = kept }
    }

    func applyLevel() {
        widget.level = alwaysOnTop ? .floating : .normal
        window.level = alwaysOnTop && mode == .window && !fullScreen ? .floating : .normal
    }

    func applyFrame(_ frame: NSRect, to target: NSWindow) {
        var placed = frame
        if offscreen, target === widget { placed.origin = AssistantWindowController.offscreenOrigin }
        target.setFrame(placed, display: false)
    }

    func storedFrame(of target: NSWindow) -> NSRect {
        if offscreen, target === widget { return frames[.widget] ?? defaultFrame(for: .widget) }
        return target.frame
    }

    func onAScreen(_ frame: NSRect, mode: WindowMode) -> NSRect {
        let center = NSPoint(x: frame.midX, y: frame.midY)
        guard !NSScreen.screens.contains(where: { $0.frame.contains(center) }) else { return frame }
        var placed = defaultFrame(for: mode)
        if mode == .widget {
            placed = NSRect(x: placed.maxX - frame.width, y: placed.minY, width: frame.width, height: frame.height)
        }
        return placed
    }

    func defaultFrame(for mode: WindowMode) -> NSRect {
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

    func applyMouse() {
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

    func attachContent() {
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
}
