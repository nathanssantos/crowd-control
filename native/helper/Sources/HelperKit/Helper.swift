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
    private var speechVolume = 1.0
    private var levelTimer: DispatchSourceTimer?
    private var lockDescriptor: Int32 = -1
    private var lifetimeSources: [DispatchSourceProtocol] = []
    private var terminating = false
    private var openSpeech: (speech: String, resampler: StreamResampler?)?
    private var speechCounter = 0
    private var toneCounter = 0
    private var pendingStopReplies: [String: (report: JSONValue, deliver: (JSONValue) -> Void)] = [:]
    private static let stopMarkWaitSeconds = 0.25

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
        try FileManager.default.createDirectory(
            at: options.dataDirectory, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        try acquireLock()
        try queue.sync {
            control = try ControlServer(path: path(Helper.controlSocketName), queue: queue) {
                [weak self] request, reply in
                self?.handle(request, reply: reply)
            }
            captureStream = try CaptureStreamServer(path: path(Helper.captureSocketName), queue: queue)
            playbackStream = try PlaybackStreamServer(
                path: path(Helper.playbackSocketName), queue: queue,
                callbacks: .init(
                    streamOpened: { [weak self] header in self?.playbackStreamOpened(header) },
                    samplesReceived: { [weak self] samples in self?.playbackSamplesReceived(samples) },
                    streamClosed: { [weak self] in self?.playbackStreamClosed() },
                    refused: { [weak self] reason in self?.broadcast(EventName.playRefused, ["reason": .string(reason)])
                    }
                ))
            backend.onSpeechMarks = { [weak self] marks in self?.handleSpeechMarks(marks) }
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
        guard let descriptor = CommandCatalog.descriptor(named: request.command),
            let handler = handlers[request.command]
        else {
            return respond(
                .failure(
                    ControlFailure(code: ErrorCode.unknownCommand, message: "Unknown command '\(request.command)'.")))
        }
        if descriptor.testModeOnly, !options.testMode {
            return respond(
                .failure(
                    ControlFailure(
                        code: ErrorCode.testModeOnly, message: "'\(request.command)' only exists in test mode.")))
        }
        do {
            try handler(request, respond)
        } catch let failure as ControlFailure {
            respond(.failure(failure))
        } catch {
            respond(.failure(ControlFailure(code: ErrorCode.internalFailure, message: "\(error)")))
        }
    }

    private func onMain(_ respond: @escaping Respond, _ work: @escaping () throws -> JSONValue) {
        DispatchQueue.main.async {
            do {
                respond(.success(try work()))
            } catch let failure as ControlFailure {
                respond(.failure(failure))
            } catch {
                respond(.failure(ControlFailure(code: ErrorCode.internalFailure, message: "\(error)")))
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
            "playbackSampleRates": .array(PlaybackHeader.sampleRates.map { .number($0) }),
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
        registerWindowHandlers()
    }

    private func registerCaptureHandlers() {
        handlers[CommandName.captureStart] = { [unowned self] request, respond in
            guard !self.backend.isCapturing else {
                throw ControlFailure(
                    code: ErrorCode.captureAlreadyRunning,
                    message: "Capture is running; use capture.setVoiceProcessing to change it.")
            }
            let settings = try self.voiceProcessing.applying(request)
            if !self.options.testMode, !self.permissions.isGranted(.microphone) {
                throw ControlFailure.permissionMissing(.microphone)
            }
            let stream = self.captureStream
            let sink = CaptureSink(
                meter: self.meter, deliver: { data in stream?.broadcast(data) },
                clock: { [weak self] frame, uptime in
                    guard let self else { return }
                    self.broadcast(
                        EventName.captureClock,
                        [
                            "frame": .number(frame),
                            "uptimeNs": .number(Double(uptime)),
                            "sampleRate": .number(StreamFormat.sampleRate),
                            "inputLatencyNs": .number(Double(self.backend.inputLatencyNanoseconds)),
                        ])
                })
            self.voiceProcessing = settings
            self.backend.startCapture(
                settings: settings, sink: sink,
                ended: { [weak self] in
                    self?.captureEnded(reason: "sourceEnded")
                },
                completion: { [weak self] failure in
                    guard let self else { return }
                    if let failure { return respond(.failure(failure)) }
                    self.updateActivity()
                    let description = self.captureDescription()
                    self.broadcast(EventName.captureStarted, description)
                    respond(.success(description))
                })
        }
        handlers[CommandName.captureStop] = { [unowned self] _, respond in
            let wasCapturing = self.backend.isCapturing
            self.backend.stopCapture {
                self.updateActivity()
                self.waitForRelease(until: uptimeNanoseconds() + UInt64(Helper.releaseWaitSeconds * 1e9)) { held in
                    if wasCapturing {
                        self.broadcast(
                            EventName.captureStopped, ["reason": "command", "heldByThisProcess": .bool(held)])
                    }
                    respond(
                        .success([
                            "wasCapturing": .bool(wasCapturing), "heldByThisProcess": .bool(held),
                            "released": .bool(!held),
                        ]))
                }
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
            let reply = {
                self.voiceProcessing = settings
                respond(
                    .success([
                        "voiceProcessing": settings.json,
                        "appliedToRunningCapture": .bool(appliesNow),
                        "source": .string(self.backend.captureSource),
                    ]))
            }
            guard appliesNow else { return reply() }
            self.backend.applyVoiceProcessing(settings) { failure in
                if let failure {
                    respond(
                        .failure(
                            ControlFailure(
                                code: ErrorCode.captureFailed,
                                message: "Voice processing did not switch: \(failure.message)")))
                    return
                }
                reply()
            }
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
        broadcast(
            EventName.captureStopped,
            ["reason": .string(reason), "heldByThisProcess": .bool(processMonitor.ownProcessHoldsInput())])
    }

    private func waitForRelease(until deadline: UInt64, completion: @escaping (Bool) -> Void) {
        let held = processMonitor.ownProcessHoldsInput()
        guard held, uptimeNanoseconds() < deadline else { return completion(held) }
        queue.asyncAfter(deadline: .now() + 0.05) { [weak self] in
            self?.waitForRelease(until: deadline, completion: completion)
        }
    }

    private func playbackStreamOpened(_ header: PlaybackHeader) {
        speechCounter += 1
        let speech = header.speech ?? "s\(speechCounter)"
        openSpeech = (speech, StreamResampler(inputSampleRate: header.sampleRate))
        backend.speech.openSpeech(speech, sampleRate: header.sampleRate)
        do {
            try backend.playbackDemanded()
        } catch {
            FileHandle.standardError.write(Data("crowd-control-helper: playback did not start: \(error)\n".utf8))
        }
        updateActivity()
    }

    private func playbackSamplesReceived(_ samples: [Float]) {
        guard let resampler = openSpeech?.resampler else { return }
        backend.speech.append(resampler.process(samples))
    }

    private func playbackStreamClosed() {
        guard let open = openSpeech else { return }
        openSpeech = nil
        if let resampler = open.resampler { backend.speech.append(resampler.finish()) }
        if backend.speech.closeSpeech() {
            broadcast(
                EventName.playFinished,
                [
                    "speech": .string(open.speech),
                    "playedMs": 0,
                    "outputEndUptimeNs": .null,
                    "audibleUntilUptimeNs": .null,
                    "outputLatencyNs": .number(Double(backend.outputLatencyNanoseconds)),
                    "clock": .null,
                ])
            backend.scheduleIdleCheck()
        }
        updateActivity()
    }

    private func handleSpeechMarks(_ marks: [SpeechMark]) {
        let latency = backend.outputLatencyNanoseconds
        for mark in marks {
            var fields: [String: JSONValue] = [
                "speech": .string(mark.speech),
                "outputLatencyNs": .number(Double(latency)),
                "clock": .string(mark.clock),
            ]
            if let sinkFrame = mark.offlineSinkFrame { fields["offlineSinkFrame"] = .number(sinkFrame) }
            switch mark.kind {
            case .started:
                fields["sampleRate"] = .number(mark.sampleRate)
                fields["outputStartUptimeNs"] = .number(Double(mark.outputUptimeNanoseconds))
                fields["audibleFromUptimeNs"] = .number(Double(mark.outputUptimeNanoseconds + latency))
                broadcast(EventName.playStarted, .object(fields))
            case .finished, .stopped:
                fields["playedMs"] = .number(Double(mark.playedFrames) / SpeechSource.sampleRate * 1000)
                fields["outputEndUptimeNs"] = .number(Double(mark.outputUptimeNanoseconds))
                fields["audibleUntilUptimeNs"] = .number(Double(mark.outputUptimeNanoseconds + latency))
                if mark.kind == .finished {
                    broadcast(EventName.playFinished, .object(fields))
                    backend.scheduleIdleCheck()
                } else if let pending = pendingStopReplies.removeValue(forKey: mark.speech) {
                    var merged = pending.report.objectValue ?? [:]
                    merged.merge(fields) { _, timeline in timeline }
                    pending.deliver(.object(merged))
                }
            }
        }
        updateActivity()
    }

    private func registerPlaybackHandlers() {
        handlers[CommandName.playStop] = { [unowned self] _, respond in
            let droppedStream = self.playbackStream?.dropActiveStream() ?? false
            let speech = self.backend.speech.currentSpeech ?? self.openSpeech?.speech
            self.openSpeech = nil
            let deliver: (JSONValue) -> Void = { result in
                self.updateActivity()
                self.broadcast(EventName.playStopped, result)
                respond(.success(result))
            }
            self.backend.stopPlayback { report in
                var fields = report.json.objectValue ?? [:]
                fields["droppedStream"] = .bool(droppedStream)
                fields["speech"] = report.wasPlaying ? .optional(speech) : .null
                for key in ["outputEndUptimeNs", "audibleUntilUptimeNs", "playedMs", "clock"] { fields[key] = .null }
                fields["outputLatencyNs"] = .number(Double(self.backend.outputLatencyNanoseconds))
                guard report.wasPlaying, let speech else { return deliver(.object(fields)) }
                self.pendingStopReplies[speech] = (.object(fields), deliver)
                self.queue.asyncAfter(deadline: .now() + Helper.stopMarkWaitSeconds) {
                    guard let pending = self.pendingStopReplies.removeValue(forKey: speech) else { return }
                    pending.deliver(pending.report)
                }
            }
        }
        handlers[CommandName.playDuck] = { [unowned self] request, respond in
            let level = try request.number("level") ?? Helper.defaultDuckVolume
            guard (0...1).contains(level) else { throw ControlFailure.invalidParam("level", "must be between 0 and 1") }
            self.volume = level
            self.applyVolume()
            respond(.success(self.playbackDescription()))
        }
        handlers[CommandName.playUnduck] = { [unowned self] _, respond in
            self.volume = 1
            self.applyVolume()
            respond(.success(self.playbackDescription()))
        }
        handlers[CommandName.playSetVolume] = { [unowned self] request, respond in
            guard let level = try request.number("volume") else { throw ControlFailure.missingParam("volume") }
            guard (0...1).contains(level) else {
                throw ControlFailure.invalidParam("volume", "must be between 0 and 1")
            }
            self.speechVolume = level
            self.applyVolume()
            respond(.success(self.playbackDescription()))
        }
        handlers[CommandName.playStatus] = { [unowned self] _, respond in
            respond(.success(self.playbackDescription()))
        }
    }

    private func applyVolume() {
        backend.setVolume(Float(volume * speechVolume))
    }

    private func playbackDescription() -> JSONValue {
        [
            "speechVolume": .number(speechVolume),
            "playing": .bool(backend.speech.isActive),
            "streamOpen": .bool(playbackStream?.hasActiveStream ?? false),
            "queuedMs": .number(Double(backend.speech.queuedFrames) / SpeechSource.sampleRate * 1000),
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
                self.desktop.openApp(bundleId: bundleId, path: path, name: name, activate: activate) { respond($0) }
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

    private var assistantWindow: AssistantWindowController?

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

    private func registerWindowHandlers() {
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
        handlers[CommandName.windowSetFrame] = { [unowned self] request, respond in
            let x = try request.number("x")
            let y = try request.number("y")
            let width = try request.number("width")
            let height = try request.number("height")
            self.onMain(respond) {
                let controller = self.windowController()
                controller.setFrame(x: x, y: y, width: width, height: height)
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
        handlers[CommandName.testWindowPointer] = { [unowned self] request, respond in
            let kind = try request.requiredString("kind")
            let x = try request.number("x") ?? 0.5
            let y = try request.number("y") ?? 0.5
            guard (0...1).contains(x), (0...1).contains(y) else {
                throw ControlFailure.invalidParam("x", "x and y are fractions of the page, 0 to 1")
            }
            self.onMain(respond) {
                try self.windowController().sendPointer(kind, fractionX: x, fractionY: y)
                return ["sent": .string(kind)]
            }
        }
        handlers[CommandName.windowSetGlass] = { [unowned self] request, respond in
            let material = try request.string("material")
            let state = try request.string("state")
            let alpha = try request.number("alpha")
            let emphasized = try request.bool("emphasized")
            let clipped = try request.bool("clipped")
            self.onMain(respond) {
                try self.windowController().setGlass(
                    material: material, emphasized: emphasized, state: state, alpha: alpha, clipped: clipped)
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
                try self.windowController().replayDrag(fractionX: x, fractionY: y, dx: dx, dy: dy, steps: steps)
            }
        }
        handlers[CommandName.testWindowScript] = { [unowned self] request, respond in
            let script = try request.requiredString("script")
            DispatchQueue.main.async {
                self.windowController().evaluate(script) { respond($0) }
            }
        }
    }

    private var audioActive: Bool {
        backend.isCapturing || backend.speech.isActive || (playbackStream?.hasActiveStream ?? false)
    }

    private func updateActivity() {
        if audioActive, levelTimer == nil {
            _ = meter.take()
            let timer = DispatchSource.makeTimerSource(queue: queue)
            timer.schedule(
                deadline: .now() + .milliseconds(Helper.levelIntervalMilliseconds),
                repeating: .milliseconds(Helper.levelIntervalMilliseconds), leeway: .milliseconds(2))
            timer.setEventHandler { [weak self] in self?.emitLevels() }
            timer.resume()
            levelTimer = timer
        }
    }

    static let bandDecimals = 1000.0

    static func bandsJSON(_ bands: [Double]) -> JSONValue {
        .array(bands.map { .number(($0 * bandDecimals).rounded() / bandDecimals) })
    }

    private func emitLevels() {
        let levels = meter.take()
        broadcast(
            EventName.levels,
            [
                "input": .number(levels.input),
                "output": .number(levels.output),
                "inputDbfs": .number(PCM.decibelsFullScale(rootMeanSquare: levels.input)),
                "outputDbfs": .number(PCM.decibelsFullScale(rootMeanSquare: levels.output)),
                "inputBands": Helper.bandsJSON(levels.inputBands),
                "outputBands": Helper.bandsJSON(levels.outputBands),
            ])
        if !audioActive {
            levelTimer?.cancel()
            levelTimer = nil
        }
    }
}
