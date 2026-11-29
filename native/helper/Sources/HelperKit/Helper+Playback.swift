import AppKit
import Darwin
import Foundation
import HelperProtocol

extension Helper {
    func playbackStreamOpened(_ header: PlaybackHeader) {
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

    func playbackSamplesReceived(_ samples: [Float]) {
        guard let resampler = openSpeech?.resampler else { return }
        backend.speech.append(resampler.process(samples))
    }

    func playbackStreamClosed() {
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

    func handleSpeechMarks(_ marks: [SpeechMark]) {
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

    func registerPlaybackHandlers() {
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

}
