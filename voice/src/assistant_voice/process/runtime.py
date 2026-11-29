import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import TYPE_CHECKING

from assistant_voice.audio import Pcm
from assistant_voice.models import ModelFile
from assistant_voice.transcription import Transcript, WhisperServer

if TYPE_CHECKING:
    from assistant_voice.speech import KokoroSpeaker

Emit = Callable[[str, dict[str, object]], None]

LOADING = "loading"
READY = "ready"
UNLOADED = "unloaded"
FAILED = "failed"


class WhisperRuntime:
    def __init__(
        self, name: str, model: ModelFile, emit: Emit, log_dir: Path, *, threads: int = 4
    ) -> None:
        self.name = name
        self._model = model
        self._emit = emit
        self._log_path = log_dir / f"voice-{name}.log"
        self._threads = threads
        self._server: WhisperServer | None = None
        self._state_lock = threading.Lock()
        self._use_lock = threading.Lock()
        self._busy = 0
        self.last_used = time.monotonic()
        self.state = UNLOADED

    def pids(self) -> list[int]:
        server = self._server
        return server.pids() if server is not None else []

    def load(self) -> None:
        with self._state_lock:
            if self._server is not None:
                return
            self.state = LOADING
            self._emit("model.state", {"model": self.name, "state": LOADING})
            started = time.monotonic()
            try:
                self._server = WhisperServer(
                    self._model, threads=self._threads, log_path=self._log_path
                ).start()
            except Exception as error:
                self.state = FAILED
                self._emit(
                    "model.state", {"model": self.name, "state": FAILED, "error": str(error)}
                )
                raise
            self.state = READY
            self.last_used = time.monotonic()
            self._emit(
                "model.state",
                {
                    "model": self.name,
                    "state": READY,
                    "loadSeconds": round(time.monotonic() - started, 3),
                },
            )

    def load_in_background(self) -> None:
        threading.Thread(target=self._load_quietly, name=f"load-{self.name}", daemon=True).start()

    def _load_quietly(self) -> None:
        try:
            self.load()
        except Exception:
            return

    def unload(self, reason: str) -> bool:
        with self._state_lock:
            if self._server is None or self._busy:
                return False
            self._server.stop()
            self._server = None
            self.state = UNLOADED
            self._emit("model.state", {"model": self.name, "state": UNLOADED, "reason": reason})
            return True

    def unload_if_idle(self, idle_seconds: float) -> bool:
        if self._server is None or time.monotonic() - self.last_used < idle_seconds:
            return False
        return self.unload("idle")

    def transcribe(self, pcm: Pcm, *, prompt: str, language: str) -> Transcript:
        with self._use_lock:
            self._busy += 1
            try:
                self.load()
                server = self._server
                if server is None:
                    raise RuntimeError(f"{self.name} is not loaded")
                return server.transcribe(pcm, prompt=prompt, language=language)
            finally:
                self._busy -= 1
                self.last_used = time.monotonic()


class KokoroRuntime:
    name = "kokoro"

    def __init__(self, emit: Emit) -> None:
        self._emit = emit
        self._ready = threading.Event()
        self._speaker: "KokoroSpeaker | None" = None
        self.state = UNLOADED
        self.error = ""

    def load_in_background(self) -> None:
        threading.Thread(target=self._load, name="load-kokoro", daemon=True).start()

    def _load(self) -> None:
        self.state = LOADING
        self._emit("model.state", {"model": self.name, "state": LOADING})
        started = time.monotonic()
        try:
            from assistant_voice.speech import KokoroSpeaker

            self._speaker = KokoroSpeaker()
        except Exception as error:
            self.state = FAILED
            self.error = str(error)
            self._emit("model.state", {"model": self.name, "state": FAILED, "error": self.error})
            self._ready.set()
            return
        self.state = READY
        self._emit(
            "model.state",
            {
                "model": self.name,
                "state": READY,
                "loadSeconds": round(time.monotonic() - started, 3),
            },
        )
        self._ready.set()

    def speaker(self, timeout: float) -> "KokoroSpeaker":
        if not self._ready.wait(timeout) or self._speaker is None:
            raise RuntimeError(f"kokoro is not ready: {self.error or self.state}")
        return self._speaker
