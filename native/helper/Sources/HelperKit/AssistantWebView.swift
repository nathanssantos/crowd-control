import AppKit
import Foundation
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
    var onPressReachedPage: (() -> Void)?
    private(set) var lastPressReachedPage = false {
        didSet { if lastPressReachedPage { onPressReachedPage?() } }
    }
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
    var takesKeyboard = false
    override var canBecomeKey: Bool { takesKeyboard }
    override var canBecomeMain: Bool { false }
}

final class ScriptMessageRelay: NSObject, WKScriptMessageHandler {
    var received: ((Any) -> Void)?

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        received?(message.body)
    }
}
