import argparse
import os
import signal
import threading
import time
import uuid
from collections.abc import Callable
from pathlib import Path

from assistant_voice.models import WHISPER_LARGE, WHISPER_SMALL
from assistant_voice.process.capture import CaptureReader
from assistant_voice.process.engine import (
    DEFAULT_TAP_TIMEOUT_SECONDS,
    HOLD_MODE,
    PUSH_TO_TALK_MODES,
    EngineParts,
    PushToTalkError,
    PushToTalkRequest,
    VoiceEngine,
)
from assistant_voice.process.messages import PROTOCOL_VERSION, Command, CommandError, event
from assistant_voice.process.player import SpeechPlayer, SpeechPlayerParts, SpeechRequest
from assistant_voice.process.runtime import READY, KokoroRuntime, WhisperRuntime
from assistant_voice.process.server import ControlServer
from assistant_voice.process.settings import (
    ConfigurationError,
    end_of_speech_ms,
    speech_rate,
    utterance_terms,
)
from assistant_voice.process.timeline import PlaybackTimeline
from assistant_voice.setup import DownloadError, TlsInterceptedError, install_voice
from assistant_voice.vad import SileroVad
from assistant_voice.voices import OFFERED_VOICE_IDS, VOICE_CATALOG

SOCKET_NAME = "voice.sock"
IDLE_CHECK_SECONDS = 1.0
OWNER_CHECK_SECONDS = 1.0
SMALL_MODEL = "whisperSmall"
LARGE_MODEL = "whisperLarge"
MAXIMUM_SPEECH_CHARACTERS = 4000


def voice_install_failure(voice_id: str, error: DownloadError) -> dict[str, object]:
    failure: dict[str, object] = {
        "code": "voice.installFailed",
        "message": str(error),
        "voice": voice_id,
        "reason": error.reason,
    }
    return {**failure, "tls": True} if error.reason == TlsInterceptedError.reason else failure


class VoiceProcess:
    def __init__(self, data_dir: Path, helper_dir: Path) -> None:
        self.data_dir = data_dir
        self._server = ControlServer(data_dir / SOCKET_NAME, self.handle)
        self._stopping = threading.Event()
        self.timeline = PlaybackTimeline()
        self._vad = SileroVad()
        self.small = WhisperRuntime(SMALL_MODEL, WHISPER_SMALL, self.emit, log_dir=data_dir)
        self.large = WhisperRuntime(LARGE_MODEL, WHISPER_LARGE, self.emit, log_dir=data_dir)
        self.kokoro = KokoroRuntime(self.emit)
        self.engine = VoiceEngine(
            EngineParts(
                vad_probability=self._vad.probability,
                vad_reset=self._vad.reset,
                small=self.small,
                large=self.large,
                preload_large=self.large.load_in_background,
                emit=self.emit,
                timeline=self.timeline,
            )
        )
        self.player = SpeechPlayer(
            SpeechPlayerParts(
                playback_path=helper_dir / "playback.sock",
                kokoro=self.kokoro,
                timeline=self.timeline,
                emit=self.emit,
                settings=lambda: self.engine.settings,
            )
        )
        self.capture = CaptureReader(helper_dir / "capture.sock", self.engine, self.emit)

    def emit(self, name: str, data: dict[str, object]) -> None:
        self._server.broadcast(event(name, data))

    def start(self) -> None:
        self._server.start()
        self.emit("model.state", {"model": "vad", "state": READY})
        self.small.load_in_background()
        self.kokoro.load_in_background()
        self.capture.start()
        threading.Thread(target=self._transcribe_forever, name="transcriber", daemon=True).start()
        threading.Thread(
            target=self._unload_idle_forever, name="idle-unloader", daemon=True
        ).start()

    def _transcribe_forever(self) -> None:
        while not self._stopping.is_set():
            self.engine.run(self.engine.jobs.get())

    def _unload_idle_forever(self) -> None:
        while not self._stopping.wait(IDLE_CHECK_SECONDS):
            self.large.unload_if_idle(self.engine.settings.large_idle_seconds)
            self.engine.expire_push_to_talk()

    def children(self) -> list[dict[str, object]]:
        return [
            {"model": model.name, "pid": pid}
            for model in (self.small, self.large)
            for pid in model.pids()
        ]

    def install_voice_and_report(self, voice_id: str) -> None:
        try:
            result = install_voice(voice_id)
        except DownloadError as error:
            self.emit("error", voice_install_failure(voice_id, error))
            return
        except Exception as error:
            self.emit(
                "error", {"code": "voice.installFailed", "message": str(error), "voice": voice_id}
            )
            return
        self.emit(
            "voice.installed",
            {"id": voice_id, "sizeBytes": result["size_bytes"], "downloaded": result["downloaded"]},
        )

    def models(self) -> dict[str, str]:
        return {
            "vad": READY,
            SMALL_MODEL: self.small.state,
            LARGE_MODEL: self.large.state,
            "kokoro": self.kokoro.state,
        }

    def requested_model(self, params: dict[str, object]) -> WhisperRuntime:
        name = params.get("model")
        if name == LARGE_MODEL:
            return self.large
        if name == SMALL_MODEL:
            return self.small
        raise CommandError(
            "param.invalid", f"model must be {LARGE_MODEL} or {SMALL_MODEL}", param="model"
        )

    def handle(self, command: Command) -> dict[str, object]:
        handler = COMMAND_HANDLERS.get(command.name)
        if handler is None:
            raise CommandError("command.unknown", f"unknown command {command.name}")
        return handler(self, command.params)

    def stop(self) -> None:
        if self._stopping.is_set():
            return
        self._stopping.set()
        self.capture.stop()
        self.player.close()
        self.small.unload("quit")
        self.large.unload("quit")
        self._server.close()

    def wait(self, owner_pid: int | None) -> None:
        while not self._stopping.wait(OWNER_CHECK_SECONDS):
            if owner_pid is not None and not _alive(owner_pid):
                self.stop()


type CommandHandler = Callable[[VoiceProcess, dict[str, object]], dict[str, object]]


def _hello(process: VoiceProcess, _params: dict[str, object]) -> dict[str, object]:
    return {
        "protocolVersion": PROTOCOL_VERSION,
        "pid": os.getpid(),
        "models": process.models(),
        "settings": process.engine.settings.describe(),
        "wakeListening": process.engine.wake_listening,
        "wakeDiagnosticsUntilAt": (
            None
            if process.engine.wake_diagnostics_until is None
            else round(process.engine.wake_diagnostics_until * 1000)
        ),
        "captureConnected": process.capture.connected,
        "children": process.children(),
    }


def _configure(process: VoiceProcess, params: dict[str, object]) -> dict[str, object]:
    try:
        return {"settings": process.engine.configure(params).describe()}
    except ConfigurationError as error:
        process.emit(
            "error",
            {
                "code": "configure.refused",
                "message": f"configure changed nothing: {error}",
                "field": error.field,
            },
        )
        raise CommandError("param.invalid", str(error), param=error.field) from error


def _diagnose_wake(process: VoiceProcess, params: dict[str, object]) -> dict[str, object]:
    enabled = params.get("enabled")
    if not isinstance(enabled, bool):
        raise CommandError("param.invalid", "enabled must be true or false", param="enabled")
    until = process.engine.set_wake_diagnostics(enabled)
    return {"enabled": enabled, "untilAt": None if until is None else round(until * 1000)}


def _set_wake(process: VoiceProcess, params: dict[str, object]) -> dict[str, object]:
    enabled = params.get("enabled")
    if not isinstance(enabled, bool):
        raise CommandError("param.invalid", "enabled must be true or false", param="enabled")
    process.engine.wake_listening = enabled
    return {"wakeListening": enabled}


def _reset_capture(process: VoiceProcess, _params: dict[str, object]) -> dict[str, object]:
    process.engine.reset_stream()
    return {"reset": True}


def _open_push_to_talk(process: VoiceProcess, params: dict[str, object]) -> dict[str, object]:
    utterance_id = str(params.get("id") or uuid.uuid4().hex[:12])
    mode = params.get("mode", HOLD_MODE)
    timeout = params.get("timeoutSeconds", DEFAULT_TAP_TIMEOUT_SECONDS)
    if isinstance(timeout, bool) or not isinstance(timeout, int | float) or timeout <= 0:
        raise CommandError(
            "param.invalid",
            "timeoutSeconds must be a positive number",
            param="timeoutSeconds",
        )
    if mode not in PUSH_TO_TALK_MODES:
        raise CommandError(
            "param.invalid", f"mode must be one of {list(PUSH_TO_TALK_MODES)}", param="mode"
        )
    try:
        silence = end_of_speech_ms(params) if "endOfSpeechMs" in params else None
        process.engine.open_push_to_talk(
            PushToTalkRequest(
                utterance_id,
                utterance_terms(params),
                mode=str(mode),
                timeout_seconds=float(timeout),
                end_of_speech_ms=silence,
                continuation=params.get("continuation") is True,
            )
        )
    except ConfigurationError as error:
        raise CommandError("param.invalid", str(error), param=error.field) from error
    except PushToTalkError as error:
        raise CommandError("ptt.alreadyOpen", str(error)) from error
    return {"id": utterance_id, "mode": mode}


def _close_push_to_talk(process: VoiceProcess, _params: dict[str, object]) -> dict[str, object]:
    try:
        return {"id": process.engine.close_push_to_talk()}
    except PushToTalkError as error:
        raise CommandError("ptt.notOpen", str(error)) from error


def _cancel_push_to_talk(process: VoiceProcess, _params: dict[str, object]) -> dict[str, object]:
    return {"id": process.engine.cancel_push_to_talk()}


def _speak(process: VoiceProcess, params: dict[str, object]) -> dict[str, object]:
    text = params.get("text")
    if not isinstance(text, str) or not text.strip() or len(text) > MAXIMUM_SPEECH_CHARACTERS:
        raise CommandError(
            "param.invalid",
            f"text must have 1 to {MAXIMUM_SPEECH_CHARACTERS} characters",
            param="text",
        )
    voice = params.get("voice", process.engine.settings.voice)
    if voice not in VOICE_CATALOG:
        raise CommandError(
            "param.invalid",
            f"unknown voice: must be one of {list(OFFERED_VOICE_IDS)}",
            param="voice",
        )
    try:
        rate = speech_rate(params) if "rate" in params else None
    except ConfigurationError as error:
        raise CommandError("param.invalid", str(error), param=error.field) from error
    speech_id = str(params.get("id") or uuid.uuid4().hex[:12])
    process.player.speak(SpeechRequest(speech_id, text, str(voice), rate))
    return {"id": speech_id}


def _playback_timing(process: VoiceProcess, params: dict[str, object]) -> dict[str, object]:
    timed_speech = params.get("speech")
    if not isinstance(timed_speech, str):
        raise CommandError("param.missing", "speech is required", param="speech")
    start = _uptime_to_epoch(params.get("audibleFromUptimeNs"))
    end = _uptime_to_epoch(params.get("audibleUntilUptimeNs"))
    return {"corrected": process.timeline.correct(timed_speech, start, end)}


def _list_voices(_process: VoiceProcess, _params: dict[str, object]) -> dict[str, object]:
    return {"voices": [voice.describe() for voice in VOICE_CATALOG.values()]}


def _install(process: VoiceProcess, params: dict[str, object]) -> dict[str, object]:
    voice_id = params.get("id")
    if not isinstance(voice_id, str) or voice_id not in VOICE_CATALOG:
        raise CommandError(
            "param.invalid", "unknown voice: id must be a voice of voices.list", param="id"
        )
    threading.Thread(
        target=process.install_voice_and_report, args=(voice_id,), name="voice-install", daemon=True
    ).start()
    return {"id": voice_id, "installed": VOICE_CATALOG[voice_id].installed}


def _stop_speaking(process: VoiceProcess, _params: dict[str, object]) -> dict[str, object]:
    return {"stopped": process.player.stop()}


def _load_model(process: VoiceProcess, params: dict[str, object]) -> dict[str, object]:
    model = process.requested_model(params)
    model.load_in_background()
    return {"model": model.name, "state": model.state}


def _unload_model(process: VoiceProcess, params: dict[str, object]) -> dict[str, object]:
    model = process.requested_model(params)
    return {"model": model.name, "unloaded": model.unload("command"), "state": model.state}


def _quit(process: VoiceProcess, _params: dict[str, object]) -> dict[str, object]:
    threading.Timer(0.1, process.stop).start()
    return {"quitting": True}


COMMAND_HANDLERS: dict[str, CommandHandler] = {
    "voice.hello": _hello,
    "configure": _configure,
    "wake.diagnose": _diagnose_wake,
    "wake.set": _set_wake,
    "capture.reset": _reset_capture,
    "ptt.open": _open_push_to_talk,
    "ptt.close": _close_push_to_talk,
    "ptt.cancel": _cancel_push_to_talk,
    "speak": _speak,
    "playback.timing": _playback_timing,
    "voices.list": _list_voices,
    "voice.install": _install,
    "speak.stop": _stop_speaking,
    "model.load": _load_model,
    "model.unload": _unload_model,
    "voice.quit": _quit,
}


def _uptime_to_epoch(uptime_ns: object) -> float | None:
    if uptime_ns is None:
        return None
    if isinstance(uptime_ns, bool) or not isinstance(uptime_ns, int):
        raise CommandError(
            "param.invalid", "uptime values are integer nanoseconds", param="uptimeNs"
        )
    return time.time() - (time.clock_gettime_ns(time.CLOCK_UPTIME_RAW) - uptime_ns) / 1e9


def _alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", required=True, type=Path)
    parser.add_argument("--helper-dir", required=True, type=Path)
    parser.add_argument("--owner-pid", type=int)
    arguments = parser.parse_args()
    arguments.data_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
    process = VoiceProcess(arguments.data_dir, arguments.helper_dir)
    for signal_number in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        signal.signal(signal_number, lambda *_: process.stop())
    process.start()
    print(f"voice.sock={arguments.data_dir / SOCKET_NAME}", flush=True)
    process.wait(arguments.owner_pid)
    time.sleep(0.1)


if __name__ == "__main__":
    main()
