import AppKit
import Darwin
import Foundation
import HelperProtocol

extension Helper {
    func registerSystemHandlers() {
        handlers[CommandName.micUsers] = { [unowned self] _, respond in
            let processes = self.processMonitor.otherInputProcesses()
            respond(.success(["processes": .array(processes.map(\.json)), "excludesPid": .number(getpid())]))
        }
        registerHotkeyHandlers()
        registerTestHandlers()
        registerOpenHandlers()
        registerDesktopWindowHandlers()
    }

    private func registerHotkeyHandlers() {
        handlers[CommandName.hotkeySet] = { [unowned self] request, respond in
            let key = try request.requiredString("key")
            let modifiers = try request.strings("modifiers") ?? []
            let spec: HotkeySpec
            do {
                spec = try HotkeySpec.parse(key: key, modifiers: modifiers)
            } catch HotkeySpec.ParseError.unknownKey(let name) {
                throw ControlFailure(code: ErrorCode.hotkeyUnknownKey, message: "Unknown key '\(name)'.")
            } catch HotkeySpec.ParseError.unknownModifier(let name) {
                throw ControlFailure(code: ErrorCode.hotkeyUnknownModifier, message: "Unknown modifier '\(name)'.")
            } catch {
                throw ControlFailure(
                    code: ErrorCode.hotkeyNeedsModifier, message: "Key '\(key)' needs command, option or control.")
            }
            self.onMain(respond) {
                try self.hotkeys.register(spec)
                return ["hotkey": spec.json, "registered": true]
            }
        }
        handlers[CommandName.hotkeyClear] = { [unowned self] _, respond in
            self.onMain(respond) {
                let had = self.hotkeys.current != nil
                self.hotkeys.unregister()
                return ["cleared": .bool(had)]
            }
        }
        handlers[CommandName.testInjectHotkey] = { [unowned self] request, respond in
            let phase = try request.requiredString("phase")
            guard phase == "pressed" || phase == "released" else {
                throw ControlFailure.invalidParam("phase", "must be pressed or released")
            }
            self.onMain(respond) {
                try self.hotkeys.inject(pressed: phase == "pressed")
                return ["injected": .string(phase)]
            }
        }
    }

    private func registerTestHandlers() {
        handlers[CommandName.testSetCaptureFile] = { [unowned self] request, respond in
            let path = try request.requiredString("path")
            guard FileManager.default.isReadableFile(atPath: path) else {
                throw ControlFailure.invalidParam("path", "must be a readable file")
            }
            guard let testBackend = self.backend as? TestAudioBackend else {
                throw ControlFailure(
                    code: ErrorCode.testModeOnly, message: "Only the test backend reads a capture file.")
            }
            let atNextStart = try request.bool("atNextStart") ?? false
            guard atNextStart || !testBackend.isCapturing else {
                throw ControlFailure(
                    code: ErrorCode.captureAlreadyRunning, message: "Stop the capture before changing its file.")
            }
            testBackend.captureFile = URL(fileURLWithPath: path)
            respond(.success(["captureFile": .string(path)]))
        }
        handlers[CommandName.playTone] = { [unowned self] request, respond in
            let tone = try request.string("tone") ?? "asleep"
            guard tone == "asleep" else { throw ControlFailure.invalidParam("tone", "must be asleep") }
            guard self.openSpeech == nil, self.backend.speech.currentSpeech == nil else {
                throw ControlFailure(code: ErrorCode.playBusy, message: "A speech is playing.")
            }
            self.toneCounter += 1
            let speech = "tone-\(self.toneCounter)"
            self.playbackStreamOpened(PlaybackHeader(sampleRate: Tone.sampleRate, speech: speech))
            self.playbackSamplesReceived(Tone.asleep())
            self.playbackStreamClosed()
            respond(
                .success([
                    "speech": .string(speech), "tone": .string(tone), "durationMs": .number(Tone.durationMilliseconds),
                ]))
        }
    }

    private func registerOpenHandlers() {
        handlers[CommandName.urlOpen] = { [unowned self] request, respond in
            guard let address = try request.string("url") else { throw ControlFailure.missingParam("url") }
            guard let url = URL(string: address), let scheme = url.scheme?.lowercased(),
                scheme == "https" || scheme == "http", url.host != nil
            else {
                throw ControlFailure(code: ErrorCode.urlInvalid, message: "Only http and https addresses open.")
            }
            if self.options.testMode {
                return respond(.success(["url": .string(url.absoluteString), "opened": .bool(false)]))
            }
            DispatchQueue.main.async {
                let opened = NSWorkspace.shared.open(url)
                if opened {
                    respond(.success(["url": .string(url.absoluteString), "opened": .bool(true)]))
                } else {
                    respond(
                        .failure(
                            ControlFailure(
                                code: ErrorCode.urlOpenFailed,
                                message: "The browser did not open \(url.absoluteString).")))
                }
            }
        }
        handlers[CommandName.appOpen] = { [unowned self] request, respond in
            let bundleId = try request.string("bundleId")
            let path = try request.string("path")
            let name = try request.string("name")
            guard bundleId != nil || path != nil || name != nil else { throw ControlFailure.missingParam("bundleId") }
            let activate = try request.bool("activate") ?? true
            DispatchQueue.main.async {
                self.desktop.openApp(AppToOpen(bundleId: bundleId, path: path, name: name, activate: activate)) {
                    respond($0)
                }
            }
        }
        handlers[CommandName.appActivate] = { [unowned self] request, respond in
            let bundleId = try request.string("bundleId")
            let pid = try request.integer("pid")
            self.onMain(respond) { try self.desktop.activateApp(bundleId: bundleId, pid: pid) }
        }
        handlers[CommandName.appFrontmost] = { [unowned self] _, respond in
            self.onMain(respond) { ["app": self.desktop.frontmostApp()] }
        }
    }

    private func registerDesktopWindowHandlers() {
        handlers[CommandName.windowList] = { [unowned self] request, respond in
            let layers = try request.string("layers") ?? "normal"
            guard layers == "normal" || layers == "all" else {
                throw ControlFailure.invalidParam("layers", "must be normal or all")
            }
            respond(.success(self.desktop.listWindows(allLayers: layers == "all")))
        }
        handlers[CommandName.windowFocus] = { [unowned self] request, respond in
            guard let windowId = try request.integer("windowId") else { throw ControlFailure.missingParam("windowId") }
            self.onMain(respond) { try self.desktop.focusWindow(id: windowId) }
        }
        handlers[CommandName.notificationShow] = { [unowned self] request, respond in
            let title = try request.requiredString("title")
            let body = try request.string("body") ?? ""
            self.desktop.showNotification(title: title, body: body) { respond($0) }
        }
    }

    func registerPermissionHandlers() {
        handlers[CommandName.permissionsStatus] = { [unowned self] request, respond in
            let targets = try request.strings("automationTargets") ?? [PermissionProbe.defaultAutomationTarget]
            var automation: [String: JSONValue] = [:]
            for target in targets { automation[target] = .string(self.permissions.automation(target: target)) }
            let fields: [String: JSONValue] = [
                "microphone": .string(self.permissions.microphone()),
                "accessibility": .string(self.permissions.accessibility()),
                "screenRecording": .string(self.permissions.screenRecording()),
                "automation": .object(automation),
                "simulated": .bool(self.options.denyAllPermissions),
                "bundleIdentifier": .optional(Bundle.main.bundleIdentifier),
            ]
            guard try request.bool("includeNotifications") ?? true else {
                var result = fields
                result["notifications"] = "notChecked"
                return respond(.success(.object(result)))
            }
            self.permissions.notifications { status in
                var result = fields
                result["notifications"] = .string(status)
                respond(.success(.object(result)))
            }
        }
        handlers[CommandName.permissionsRequest] = { [unowned self] request, respond in
            let which = try request.requiredString("which")
            guard let permission = Permission(rawValue: which) else {
                throw ControlFailure.invalidParam(
                    "which", "must be one of \(Permission.allCases.map(\.rawValue).joined(separator: ", "))")
            }
            if self.options.testMode {
                throw ControlFailure(
                    code: ErrorCode.refusedInTestMode, message: "Test mode never shows a permission dialog.")
            }
            let target = try request.string("automationTarget") ?? PermissionProbe.defaultAutomationTarget
            DispatchQueue.main.async {
                self.permissions.request(permission, automationTarget: target) { result in
                    respond(.success(["permission": .string(which), "result": .string(result)]))
                }
            }
        }
    }
}
