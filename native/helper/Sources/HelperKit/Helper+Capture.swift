import AppKit
import Darwin
import Foundation
import HelperProtocol

extension Helper {
    func registerCaptureHandlers() {
        handlers[CommandName.captureStart] = { [unowned self] request, respond in
            try self.startCapture(request, respond: respond)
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
            description["engineRebuilds"] = .number(Double(self.routeFollower.rebuilds))
            respond(.success(.object(description)))
        }
        registerVoiceProcessingHandler()
    }

    private func startCapture(_ request: ControlRequest, respond: @escaping Respond) throws {
        guard !self.backend.isCapturing else {
            throw ControlFailure(
                code: ErrorCode.captureAlreadyRunning,
                message: "Capture is running; use capture.setVoiceProcessing to change it.")
        }
        let settings = try self.voiceProcessing.applying(request)
        if !self.options.testMode, !self.permissions.isGranted(.microphone) {
            throw ControlFailure.permissionMissing(.microphone)
        }
        let sink = makeCaptureSink()
        self.voiceProcessing = settings
        self.backend.startCapture(
            CaptureRequest(
                settings: settings, sink: sink,
                ended: { [weak self] in
                    self?.captureEnded(reason: "sourceEnded")
                }),
            completion: { [weak self] failure in
                guard let self else { return }
                if let failure { return respond(.failure(failure)) }
                self.updateActivity()
                let description = self.captureDescription()
                self.broadcast(EventName.captureStarted, description)
                respond(.success(description))
            })
    }

    private func makeCaptureSink() -> CaptureSink {
        let stream = self.captureStream
        return CaptureSink(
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
    }

    private func registerVoiceProcessingHandler() {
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
            "firstAudio": backend.captureFirstAudio?.json ?? .null,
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

}
