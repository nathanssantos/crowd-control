import AppKit
import Darwin
import Foundation
import HelperProtocol

public final class Helper {
    public static let name = "Crowd Control"
    public static let version = "0.1.0"
    public static let controlSocketName = "control.sock"
    public static let captureSocketName = "capture.sock"
    public static let playbackSocketName = "playback.sock"
    public static let lockFileName = "helper.lock"

    typealias Respond = (Result<JSONValue, ControlFailure>) -> Void
    typealias Handler = (ControlRequest, @escaping Respond) throws -> Void

    private static let levelIntervalMilliseconds = 33
    private static let releaseWaitSeconds = 1.0
    private static let defaultDuckVolume = 0.25

    private let options: HelperOptions
    private let queue = DispatchQueue(label: "crowd-control.helper")
    private let captureQueue = DispatchQueue(label: "crowd-control.helper.capture")
    private let meter = LevelMeter()
    private let permissions: PermissionProbe
    private let desktop: Desktop
    private let hotkeys = HotkeyRegistrar()
    private let processMonitor: AudioProcessMonitor
    private let backend: AudioBackend
    private var control: ControlServer?
    private var captureStream: CaptureStreamServer?
    private var playbackStream: PlaybackStreamServer?
    private var handlers: [String: Handler] = [:]
    private var voiceProcessing = VoiceProcessingSettings.listeningOnly
    private var volume = 1.0
    private var levelTimer: DispatchSourceTimer?
    private var lockDescriptor: Int32 = -1
    private var lifetimeSources: [DispatchSourceProtocol] = []
    private var terminating = false

    public init(options: HelperOptions) throws {
        self.options = options
        permissions = PermissionProbe(denyAll: options.denyAllPermissions)
        desktop = Desktop(permissions: permissions)
        processMonitor = AudioProcessMonitor(queue: queue)
        if options.testMode {
            backend = try TestAudioBackend(
                queue: queue,
                captureQueue: captureQueue,
                captureFile: options.captureFile,
                playbackSink: options.playbackSink,
                meter: meter
            )
        } else {
            backend = LiveAudioBackend(queue: queue, meter: meter)
        }
        registerHandlers()
    }

    private func path(_ name: String) -> String {
        options.dataDirectory.appendingPathComponent(name).path
    }

    public func start() throws {
        try FileManager.default.createDirectory(at: options.dataDirectory, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        try acquireLock()
        try queue.sync {
            control = try ControlServer(path: path(Helper.controlSocketName), queue: queue) { [weak self] request, reply in
                self?.handle(request, reply: reply)
            }
            captureStream = try CaptureStreamServer(path: path(Helper.captureSocketName), queue: queue)
            playbackStream = try PlaybackStreamServer(path: path(Helper.playbackSocketName), queue: queue, callbacks: .init(
                streamOpened: { [weak self] in self?.playbackStreamOpened() },
                samplesReceived: { [weak self] samples in self?.backend.feeder.append(samples) },
                streamClosed: { [weak self] in self?.backend.feeder.closeStream() }
            ))
            backend.feeder.onStarted = { [weak self] in self?.broadcast(EventName.playStarted, [:]) }
            backend.feeder.onFinished = { [weak self] in
                guard let self else { return }
                self.broadcast(EventName.playFinished, [:])
                self.backend.scheduleIdleCheck()
                self.updateActivity()
            }
            processMonitor.start { [weak self] processes in
                self?.broadcast(EventName.micUsersChanged, ["processes": .array(processes.map(\.json))])
            }
        }
        hotkeys.onPhase = { [weak self] phase in
            guard let self else { return }
            let spec = self.hotkeys.current?.json ?? .null
            self.broadcast(phase == "pressed" ? EventName.hotkeyPressed : EventName.hotkeyReleased, ["hotkey": spec])
        }
        hotkeys.install()
        watchLifetime()
        let ready: JSONValue = ["event": "helper.ready", "data": helloResult()]
        FileHandle.standardOutput.write(ready.lineEncoded)
    }

    private func acquireLock() throws {
        let descriptor = open(path(Helper.lockFileName), O_CREAT | O_RDWR, 0o600)
        guard descriptor >= 0 else { throw SocketError.system("open lock file") }
        guard flock(descriptor, LOCK_EX | LOCK_NB) == 0 else {
            Darwin.close(descriptor)
            throw SocketError(description: "another helper already runs on \(options.dataDirectory.path)")
        }
        ftruncate(descriptor, 0)
        let pid = "\(getpid())\n"
        _ = pid.withCString { write(descriptor, $0, strlen($0)) }
        lockDescriptor = descriptor
    }

    private func watchLifetime() {
        for signalNumber in [SIGTERM, SIGINT, SIGHUP] {
            signal(signalNumber, SIG_IGN)
            let source = DispatchSource.makeSignalSource(signal: signalNumber, queue: queue)
            source.setEventHandler { [weak self] in self?.terminate(reason: "signal \(signalNumber)") }
            source.resume()
            lifetimeSources.append(source)
        }
        guard let owner = options.ownerPid else { return }
        let source = DispatchSource.makeProcessSource(identifier: owner, eventMask: .exit, queue: queue)
        source.setEventHandler { [weak self] in self?.terminate(reason: "owner \(owner) exited") }
        source.resume()
        lifetimeSources.append(source)
        if kill(owner, 0) != 0, errno == ESRCH {
            queue.async { [weak self] in self?.terminate(reason: "owner \(owner) is not running") }
        }
    }

    private func terminate(reason: String) {
        guard !terminating else { return }
        terminating = true
        FileHandle.standardError.write(Data("crowd-control-helper: stopping (\(reason))\n".utf8))
        backend.shutdown()
        processMonitor.stop()
        control?.stop()
        captureStream?.stop()
        playbackStream?.stop()
        DispatchQueue.main.async {
            self.hotkeys.unregister()
            exit(0)
        }
    }

    private func broadcast(_ event: String, _ data: JSONValue) {
        control?.broadcast(ControlLine.event(name: event, uptimeNanoseconds: uptimeNanoseconds(), data: data))
    }

    private func handle(_ request: ControlRequest, reply: @escaping (Data) -> Void) {
        var answered = false
        let lock = NSLock()
        let respond: Respond = { result in
            lock.lock()
            let first = !answered
            answered = true
            lock.unlock()
            guard first else { return }
            switch result {
            case .success(let value): reply(ControlLine.success(id: request.id, result: value))
            case .failure(let failure): reply(ControlLine.failure(id: request.id, failure: failure))
            }
        }
        guard let descriptor = CommandCatalog.descriptor(named: request.command), let handler = handlers[request.command] else {
            return respond(.failure(ControlFailure(code: ErrorCode.unknownCommand, message: "Unknown command '\(request.command)'.")))
        }
        if descriptor.testModeOnly, !options.testMode {
            return respond(.failure(ControlFailure(code: ErrorCode.testModeOnly, message: "'\(request.command)' only exists in test mode.")))
        }
        do {
            try handler(request, respond)
        } catch let failure as ControlFailure {
            respond(.failure(failure))
        } catch {
            respond(.failure(ControlFailure(code: "internal", message: "\(error)")))
        }
    }

    private func onMain(_ respond: @escaping Respond, _ work: @escaping () throws -> JSONValue) {
        DispatchQueue.main.async {
            do {
                respond(.success(try work()))
            } catch let failure as ControlFailure {
                respond(.failure(failure))
            } catch {
                respond(.failure(ControlFailure(code: "internal", message: "\(error)")))
            }
        }
    }

    private func helloResult() -> JSONValue {
        [
            "name": .string(Helper.name),
            "version": .string(Helper.version),
            "protocolVersion": .number(ProtocolVersion.current),
            "pid": .number(getpid()),
            "mode": .string(options.testMode ? "test" : "live"),
            "bundleIdentifier": .optional(Bundle.main.bundleIdentifier),
            "executable": .optional(Bundle.main.executablePath),
            "sockets": [
                "control": .string(path(Helper.controlSocketName)),
                "capture": .string(path(Helper.captureSocketName)),
                "playback": .string(path(Helper.playbackSocketName)),
            ],
            "audioFormat": StreamFormat.json,
            "commands": .array(CommandCatalog.all.map(\.json)),
        ]
    }

    private func registerHandlers() {
        handlers[CommandName.hello] = { [unowned self] _, respond in respond(.success(self.helloResult())) }
        handlers[CommandName.quit] = { [unowned self] _, respond in
            respond(.success(["quitting": true]))
            self.queue.asyncAfter(deadline: .now() + 0.1) { self.terminate(reason: "helper.quit") }
        }
        registerCaptureHandlers()
        registerPlaybackHandlers()
        registerSystemHandlers()
        registerPermissionHandlers()
    }

    private func registerCaptureHandlers() {
        handlers[CommandName.captureStart] = { [unowned self] request, respond in
            guard !self.backend.isCapturing else {
                throw ControlFailure(code: ErrorCode.captureAlreadyRunning, message: "Capture is running; use capture.setVoiceProcessing to change it.")
            }
            let settings = try self.voiceProcessing.applying(request)
            if !self.options.testMode, !self.permissions.isGranted(.microphone) {
                throw ControlFailure.permissionMissing(.microphone)
            }
            let stream = self.captureStream
            let sink = CaptureSink(meter: self.meter) { data in stream?.broadcast(data) }
            try self.backend.startCapture(settings: settings, sink: sink) { [weak self] in
                self?.captureEnded(reason: "sourceEnded")
            }
            self.voiceProcessing = settings
            self.updateActivity()
            let description = self.captureDescription()
            self.broadcast(EventName.captureStarted, description)
            respond(.success(description))
        }
        handlers[CommandName.captureStop] = { [unowned self] _, respond in
            let wasCapturing = self.backend.isCapturing
            self.backend.stopCapture()
            self.updateActivity()
            self.waitForRelease(until: uptimeNanoseconds() + UInt64(Helper.releaseWaitSeconds * 1e9)) { held in
                if wasCapturing {
                    self.broadcast(EventName.captureStopped, ["reason": "command", "heldByThisProcess": .bool(held)])
                }
                respond(.success(["wasCapturing": .bool(wasCapturing), "heldByThisProcess": .bool(held), "released": .bool(!held)]))
            }
        }
        handlers[CommandName.captureStatus] = { [unowned self] _, respond in
            var description = self.captureDescription().objectValue ?? [:]
            description["capturing"] = .bool(self.backend.isCapturing)
            description["heldByThisProcess"] = .bool(self.processMonitor.ownProcessHoldsInput())
            description["captureClients"] = .number(self.captureStream?.clientCount ?? 0)
            respond(.success(.object(description)))
        }
        handlers[CommandName.captureSetVoiceProcessing] = { [unowned self] request, respond in
            let settings = try self.voiceProcessing.applying(request)
            let appliesNow = self.backend.isCapturing && self.backend.captureSource == "microphone"
            if appliesNow { try self.backend.applyVoiceProcessing(settings) }
            self.voiceProcessing = settings
            respond(.success([
                "voiceProcessing": settings.json,
                "appliedToRunningCapture": .bool(appliesNow),
                "source": .string(self.backend.captureSource),
            ]))
        }
    }

    private func captureDescription() -> JSONValue {
        [
            "source": .string(backend.captureSource),
            "voiceProcessing": voiceProcessing.json,
            "startedAtUptimeNs": backend.captureStartedAtUptimeNanoseconds.map { .number(Double($0)) } ?? .null,
            "format": StreamFormat.json,
        ]
    }

    private func captureEnded(reason: String) {
        updateActivity()
        broadcast(EventName.captureStopped, ["reason": .string(reason), "heldByThisProcess": .bool(processMonitor.ownProcessHoldsInput())])
    }

    private func waitForRelease(until deadline: UInt64, completion: @escaping (Bool) -> Void) {
        let held = processMonitor.ownProcessHoldsInput()
        guard held, uptimeNanoseconds() < deadline else { return completion(held) }
        queue.asyncAfter(deadline: .now() + 0.05) { [weak self] in self?.waitForRelease(until: deadline, completion: completion) }
    }

    private func playbackStreamOpened() {
        do {
            try backend.playbackDemanded()
        } catch {
            FileHandle.standardError.write(Data("crowd-control-helper: playback did not start: \(error)\n".utf8))
        }
        backend.feeder.openStream()
        updateActivity()
    }

    private func registerPlaybackHandlers() {
        handlers[CommandName.playStop] = { [unowned self] _, respond in
            let droppedStream = self.playbackStream?.dropActiveStream() ?? false
            self.backend.stopPlayback { report in
                var fields = report.json.objectValue ?? [:]
                fields["droppedStream"] = .bool(droppedStream)
                let result = JSONValue.object(fields)
                self.updateActivity()
                self.broadcast(EventName.playStopped, result)
                respond(.success(result))
            }
        }
        handlers[CommandName.playDuck] = { [unowned self] request, respond in
            let level = try request.number("level") ?? Helper.defaultDuckVolume
            guard (0...1).contains(level) else { throw ControlFailure.invalidParam("level", "must be between 0 and 1") }
            self.volume = level
            self.backend.setVolume(Float(level))
            respond(.success(self.playbackDescription()))
        }
        handlers[CommandName.playUnduck] = { [unowned self] _, respond in
            self.volume = 1
            self.backend.setVolume(1)
            respond(.success(self.playbackDescription()))
        }
        handlers[CommandName.playStatus] = { [unowned self] _, respond in
            respond(.success(self.playbackDescription()))
        }
    }

    private func playbackDescription() -> JSONValue {
        [
            "playing": .bool(backend.feeder.isActive),
            "streamOpen": .bool(playbackStream?.hasActiveStream ?? false),
            "queuedMs": .number(Double(backend.feeder.queuedFrames) / Double(StreamFormat.sampleRate) * 1000),
            "volume": .number(volume),
            "ducked": .bool(volume < 1),
        ]
    }

    private func registerSystemHandlers() {
        handlers[CommandName.micUsers] = { [unowned self] _, respond in
            let processes = self.processMonitor.otherInputProcesses()
            respond(.success(["processes": .array(processes.map(\.json)), "excludesPid": .number(getpid())]))
        }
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
                throw ControlFailure(code: ErrorCode.hotkeyNeedsModifier, message: "Key '\(key)' needs command, option or control.")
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
            guard phase == "pressed" || phase == "released" else { throw ControlFailure.invalidParam("phase", "must be pressed or released") }
            self.onMain(respond) {
                try self.hotkeys.inject(pressed: phase == "pressed")
                return ["injected": .string(phase)]
            }
        }
        handlers[CommandName.appOpen] = { [unowned self] request, respond in
            let bundleId = try request.string("bundleId")
            let path = try request.string("path")
            guard bundleId != nil || path != nil else { throw ControlFailure.missingParam("bundleId") }
            let activate = try request.bool("activate") ?? true
            DispatchQueue.main.async {
                self.desktop.openApp(bundleId: bundleId, path: path, activate: activate) { respond($0) }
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
        handlers[CommandName.windowList] = { [unowned self] _, respond in
            respond(.success(self.desktop.listWindows()))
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

    private func registerPermissionHandlers() {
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
                throw ControlFailure.invalidParam("which", "must be one of \(Permission.allCases.map(\.rawValue).joined(separator: ", "))")
            }
            if self.options.testMode {
                throw ControlFailure(code: ErrorCode.refusedInTestMode, message: "Test mode never shows a permission dialog.")
            }
            let target = try request.string("automationTarget") ?? PermissionProbe.defaultAutomationTarget
            DispatchQueue.main.async {
                self.permissions.request(permission, automationTarget: target) { result in
                    respond(.success(["permission": .string(which), "result": .string(result)]))
                }
            }
        }
    }

    private var audioActive: Bool {
        backend.isCapturing || backend.feeder.isActive || (playbackStream?.hasActiveStream ?? false)
    }

    private func updateActivity() {
        if audioActive, levelTimer == nil {
            _ = meter.take()
            let timer = DispatchSource.makeTimerSource(queue: queue)
            timer.schedule(deadline: .now() + .milliseconds(Helper.levelIntervalMilliseconds), repeating: .milliseconds(Helper.levelIntervalMilliseconds), leeway: .milliseconds(2))
            timer.setEventHandler { [weak self] in self?.emitLevels() }
            timer.resume()
            levelTimer = timer
        }
    }

    private func emitLevels() {
        let levels = meter.take()
        broadcast(EventName.levels, [
            "input": .number(levels.input),
            "output": .number(levels.output),
            "inputDbfs": .number(PCM.decibelsFullScale(rootMeanSquare: levels.input)),
            "outputDbfs": .number(PCM.decibelsFullScale(rootMeanSquare: levels.output)),
        ])
        if !audioActive {
            levelTimer?.cancel()
            levelTimer = nil
        }
    }
}
