import AppKit
import Foundation
import HelperProtocol

extension AssistantWindowController {
    static let collectionFlags: [(SpacesBehavior, NSWindow.CollectionBehavior)] = [
        (.joinsAllSpaces, .canJoinAllSpaces),
        (.showsOverFullScreenApps, .fullScreenAuxiliary),
        (.staysPutInMissionControl, .stationary),
        (.skipsWindowCycling, .ignoresCycle),
        (.opensItsOwnFullScreen, .fullScreenPrimary),
        (.managedBySpaces, .managed),
    ]

    static func collectionBehavior(for mode: WindowMode) -> NSWindow.CollectionBehavior {
        let wanted = WindowSpaces.behavior(for: mode)
        return NSWindow.CollectionBehavior(collectionFlags.filter { wanted.contains($0.0) }.map(\.1))
    }

    static func spacesBehavior(of target: NSWindow) -> [String] {
        collectionFlags.filter { target.collectionBehavior.contains($0.1) }.map(\.0.rawValue)
    }

    static func displays() -> [DisplayArea] {
        NSScreen.screens.map { DisplayArea(frame: $0.frame, visible: $0.visibleFrame) }
    }

    func observeWherePersonIs() {
        guard !offscreen else { return }
        NSWorkspace.shared.notificationCenter.addObserver(
            self, selector: #selector(personMoved(_:)), name: NSWorkspace.activeSpaceDidChangeNotification,
            object: nil)
        NotificationCenter.default.addObserver(
            self, selector: #selector(personMoved(_:)), name: NSApplication.didChangeScreenParametersNotification,
            object: nil)
    }

    @objc func personMoved(_ notification: Notification) {
        followPerson()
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

    func bringTheWindowToThePerson() {
        if window.isMiniaturized { window.deminiaturize(nil) }
        let elsewhere = !fullScreen && !window.isOnActiveSpace
        let kept = window.collectionBehavior
        if elsewhere { window.collectionBehavior = kept.union(.moveToActiveSpace) }
        NSApp.activate()
        window.makeKeyAndOrderFront(nil)
        if elsewhere { window.collectionBehavior = kept }
    }

    func followPerson() {
        guard visible, mode == .widget, !offscreen else { return }
        let placed = WidgetPlacement.frame(
            widget.frame, displays: AssistantWindowController.displays(), pointer: NSEvent.mouseLocation)
        guard placed != widget.frame else { return }
        frames[.widget] = placed
        widget.setFrame(placed, display: true)
    }
}
