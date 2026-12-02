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
    static let releaseWaitSeconds = 1.0
    static let defaultDuckVolume = 0.25

    let options: HelperOptions
    let queue = DispatchQueue(label: "crowd-control.helper")
    private let captureQueue = DispatchQueue(label: "crowd-control.helper.capture")
    let meter = LevelMeter()
    let permissions: PermissionProbe
    let desktop: Desktop
    let hotkeys = HotkeyRegistrar()
    let processMonitor: AudioProcessMonitor
    let backend: AudioBackend
    let routeWatcher: AudioRouteWatcher
    let routeFollower: AudioRouteFollower
    var control: ControlServer?
    var captureStream: CaptureStreamServer?
    var playbackStream: PlaybackStreamServer?
    var handlers: [String: Handler] = [:]
    var voiceProcessing = VoiceProcessingSettings.listeningOnly
    var volume = 1.0
    var speechVolume = 1.0
    private var levelTimer: DispatchSourceTimer?
    private var lockDescriptor: Int32 = -1
    private var lifetimeSources: [DispatchSourceProtocol] = []
    private var terminating = false
    var openSpeech: (speech: String, resampler: StreamResampler?)?
    var speechCounter = 0
    var toneCounter = 0
    var pendingStopReplies: [String: (report: JSONValue, deliver: (JSONValue) -> Void)] = [:]
    static let stopMarkWaitSeconds = 0.25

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
            routeWatcher = SimulatedRouteWatcher()
        } else {
            backend = LiveAudioBackend(queue: queue, meter: meter)
            routeWatcher = CoreAudioRouteWatcher(queue: queue)
        }
        let follower = AudioRouteFollower(watcher: routeWatcher, backend: backend, queue: queue)
        backend.currentChoice = { [weak follower] in follower?.choice ?? .none }
        routeFollower = follower
        registerHandlers()
    }

    func path(_ name: String) -> String {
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
            backend.onEngineStarted = { [weak self] report in
                Helper.logAudio(report.logLine)
                self?.broadcast(EventName.audioEngineStarted, report.json)
            }
            backend.onEngineFailed = { [weak self] failure in
                Helper.logAudio(failure.logLine)
                self?.broadcast(EventName.audioEngineFailed, failure.json)
            }
            routeFollower.onDevicesChanged = { [weak self] view in
                self?.broadcast(EventName.audioDevicesChanged, view.json)
            }
            routeFollower.start()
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
        dockReopen.reopened = { [weak self] in self?.assistantWindow?.reopen() }
        NSApp.delegate = dockReopen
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
        routeFollower.stop()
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

    func broadcast(_ event: String, _ data: JSONValue) {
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

    func onMain(_ respond: @escaping Respond, _ work: @escaping () throws -> JSONValue) {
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
        registerAudioDeviceHandlers()
        registerSystemHandlers()
        registerPermissionHandlers()
        registerWindowHandlers()
    }

    var assistantWindow: AssistantWindowController?
    let dockReopen = DockReopen()

}

extension Helper {
    private var audioActive: Bool {
        backend.isCapturing || backend.speech.isActive || (playbackStream?.hasActiveStream ?? false)
    }

    func updateActivity() {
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
