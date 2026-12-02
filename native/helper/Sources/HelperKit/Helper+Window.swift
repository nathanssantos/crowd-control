import AppKit
import Darwin
import Foundation
import HelperProtocol

extension Helper {
    private func windowController() -> AssistantWindowController {
        if let assistantWindow { return assistantWindow }
        let created = AssistantWindowController(
            storeURL: options.windowState
                ?? options.dataDirectory.appendingPathComponent(AssistantWindowController.storeFileName),
            offscreen: options.testMode
        )
        created.onChange = { [weak self] state in self?.broadcast(EventName.windowChanged, state) }
        created.onMenuSelected = { [weak self] id in self?.broadcast(EventName.windowMenuSelected, ["id": .string(id)])
        }
        created.onLoaded = { [weak self] url in self?.broadcast(EventName.windowLoaded, ["url": .string(url)]) }
        assistantWindow = created
        return created
    }

    func registerWindowHandlers() {
        registerWindowDisplayHandlers()
        registerWindowPersonHandlers()
        registerWindowShapeHandlers()
        registerWindowMenuHandlers()
        registerWindowTestHandlers()
        registerPointerTestHandler()
        registerKeyboardTestHandlers()
    }

    private func registerWindowDisplayHandlers() {
        handlers[CommandName.windowShow] = { [unowned self] request, respond in
            let address = try request.requiredString("url")
            guard let url = URL(string: address), url.scheme != nil else {
                throw ControlFailure.invalidParam("url", "must be an absolute URL")
            }
            let token = try request.string("token")
            let mode = try request.string("mode").map { value -> WindowMode in
                guard let parsed = WindowMode(rawValue: value) else {
                    throw ControlFailure.invalidParam("mode", "must be widget or window")
                }
                return parsed
            }
            self.onMain(respond) {
                let controller = self.windowController()
                if let mode { controller.setMode(mode) }
                try controller.show(url: url, token: token)
                return controller.state()
            }
        }
        handlers[CommandName.windowHide] = { [unowned self] _, respond in
            self.onMain(respond) {
                let controller = self.windowController()
                controller.hide()
                return controller.state()
            }
        }
    }

    private func registerWindowPersonHandlers() {
        handlers[CommandName.windowFollowPerson] = { [unowned self] _, respond in
            self.onMain(respond) {
                let controller = self.windowController()
                controller.followPerson()
                return controller.state()
            }
        }
        handlers[CommandName.testWindowReopen] = { [unowned self] _, respond in
            self.onMain(respond) {
                let controller = self.windowController()
                controller.reopen()
                return controller.state()
            }
        }
    }

    private func registerWindowShapeHandlers() {
        handlers[CommandName.windowSetFrame] = { [unowned self] request, respond in
            let x = try request.number("x")
            let y = try request.number("y")
            let width = try request.number("width")
            let height = try request.number("height")
            self.onMain(respond) {
                let controller = self.windowController()
                controller.setFrame(FrameRequest(x: x, y: y, width: width, height: height))
                return controller.state()
            }
        }
        handlers[CommandName.windowSetMode] = { [unowned self] request, respond in
            guard let mode = WindowMode(rawValue: try request.requiredString("mode")) else {
                throw ControlFailure.invalidParam("mode", "must be widget or window")
            }
            self.onMain(respond) {
                let controller = self.windowController()
                controller.setMode(mode)
                return controller.state()
            }
        }
        handlers[CommandName.windowSetInteractive] = { [unowned self] request, respond in
            guard let interactive = try request.bool("interactive") else {
                throw ControlFailure.missingParam("interactive")
            }
            self.onMain(respond) {
                let controller = self.windowController()
                controller.setInteractive(interactive)
                return controller.state()
            }
        }
        handlers[CommandName.windowPerform] = { [unowned self] request, respond in
            guard let action = WindowAction(rawValue: try request.requiredString("action")) else {
                throw ControlFailure.invalidParam(
                    "action", "must be one of \(WindowAction.allCases.map(\.rawValue).joined(separator: ", "))")
            }
            self.onMain(respond) { self.windowController().perform(action) }
        }
    }

    private func registerWindowMenuHandlers() {
        handlers[CommandName.windowSetMenu] = { [unowned self] request, respond in
            let items: [WindowMenuItem]
            do {
                items = try WindowMenuItem.parseList(request.params["items"])
            } catch let error as WindowMenuItem.ParseError {
                throw ControlFailure.invalidParam("items", error.description)
            }
            self.onMain(respond) {
                let controller = self.windowController()
                controller.setMenu(items)
                return controller.state()
            }
        }
        handlers[CommandName.windowState] = { [unowned self] _, respond in
            self.onMain(respond) { self.windowController().state() }
        }
        handlers[CommandName.testMenuSelect] = { [unowned self] request, respond in
            let id = try request.requiredString("id")
            self.onMain(respond) {
                try self.windowController().select(menuItem: id, requireEnabled: true)
                return ["selected": .string(id)]
            }
        }
        handlers[CommandName.windowInspect] = { [unowned self] _, respond in
            self.onMain(respond) { self.windowController().inspect() }
        }
    }

    private func registerWindowTestHandlers() {
        handlers[CommandName.windowSetGlass] = { [unowned self] request, respond in
            let material = try request.string("material")
            let state = try request.string("state")
            let alpha = try request.number("alpha")
            let emphasized = try request.bool("emphasized")
            let clipped = try request.bool("clipped")
            self.onMain(respond) {
                try self.windowController().setGlass(
                    GlassChange(
                        material: material, emphasized: emphasized, state: state, alpha: alpha, clipped: clipped))
            }
        }
        handlers[CommandName.windowReplayDrag] = { [unowned self] request, respond in
            let x = try request.number("x") ?? 0.5
            let y = try request.number("y") ?? 0.5
            guard (0...1).contains(x), (0...1).contains(y) else {
                throw ControlFailure.invalidParam("x", "x and y are fractions of the page, 0 to 1")
            }
            let dx = try request.number("dx") ?? 0
            let dy = try request.number("dy") ?? 0
            let steps = Int(try request.number("steps") ?? 8)
            guard (1...200).contains(steps) else { throw ControlFailure.invalidParam("steps", "must be 1 to 200") }
            self.onMain(respond) {
                try self.windowController().replayDrag(
                    ReplayedDrag(fractionX: x, fractionY: y, dx: dx, dy: dy, steps: steps))
            }
        }
        handlers[CommandName.testWindowScript] = { [unowned self] request, respond in
            let script = try request.requiredString("script")
            DispatchQueue.main.async {
                self.windowController().evaluate(script) { respond($0) }
            }
        }
    }

    private func registerPointerTestHandler() {
        handlers[CommandName.testWindowPointer] = { [unowned self] request, respond in
            let kind = try request.requiredString("kind")
            let x = try request.number("x") ?? 0.5
            let y = try request.number("y") ?? 0.5
            guard (0...1).contains(x), (0...1).contains(y) else {
                throw ControlFailure.invalidParam("x", "x and y are fractions of the page, 0 to 1")
            }
            DispatchQueue.main.async {
                let controller = self.windowController()
                do {
                    try controller.sendPointer(kind, fractionX: x, fractionY: y)
                } catch let failure as ControlFailure {
                    return respond(.failure(failure))
                } catch {
                    return respond(.failure(ControlFailure(code: ErrorCode.internalFailure, message: "\(error)")))
                }
                guard kind == "down" else { return respond(.success(["sent": .string(kind)])) }
                controller.whenActiveIsKey { respond(.success(["sent": .string(kind)])) }
            }
        }
    }

    private func registerKeyboardTestHandlers() {
        handlers[CommandName.testWindowKey] = { [unowned self] request, respond in
            let key = try request.requiredString("key")
            guard key.count == 1 else { throw ControlFailure.invalidParam("key", "is one character") }
            self.onMain(respond) {
                try self.windowController().sendCommandKey(key)
                return ["sent": .string(key)]
            }
        }
        handlers[CommandName.testWindowResignKey] = { [unowned self] _, respond in
            self.onMain(respond) {
                let controller = self.windowController()
                controller.active.resignKey()
                return ["key": .bool(controller.active.isKeyWindow)]
            }
        }
    }
}
