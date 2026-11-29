import queue
import re
import socket
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from assistant_voice.audio import Pcm, resample
from assistant_voice.process.runtime import KokoroRuntime
from assistant_voice.process.settings import VoiceSettings
from assistant_voice.process.timeline import PlaybackTimeline
from assistant_voice.speech import SpeechWording, VoiceNotInstalledError
from assistant_voice.voices import engine_speed

Emit = Callable[[str, dict[str, object]], None]
KOKORO_READY_TIMEOUT_SECONDS = 60.0
HEADER_SPEECH_ID = re.compile(r"[A-Za-z0-9._-]{1,64}")


def stream_header(speech_id: str, rate: int, *, header: bool = True) -> bytes:
    if not header:
        return b""
    fields = [f"rate={rate}"]
    if HEADER_SPEECH_ID.fullmatch(speech_id):
        fields.append(f"speech={speech_id}")
    return ("CCPCM/1 " + " ".join(fields) + "\n").encode("ascii")


@dataclass(frozen=True)
class SpeechRequest:
    speech_id: str
    text: str
    voice: str
    rate: float | None = None


class _StoppedError(Exception):
    pass


@dataclass(frozen=True)
class SpeechPlayerParts:
    playback_path: Path
    kokoro: KokoroRuntime
    timeline: PlaybackTimeline
    emit: Emit
    settings: Callable[[], VoiceSettings]


class SpeechPlayer:
    def __init__(self, parts: SpeechPlayerParts, *, clock: Callable[[], float] = time.time) -> None:
        self._playback_path = parts.playback_path
        self._kokoro = parts.kokoro
        self._timeline = parts.timeline
        self._emit = parts.emit
        self._settings = parts.settings
        self._clock = clock
        self._requests: queue.Queue[SpeechRequest | None] = queue.Queue()
        self._lock = threading.Lock()
        self._current: SpeechRequest | None = None
        self._socket: socket.socket | None = None
        self._stop_generation = 0
        self._thread = threading.Thread(target=self._run, name="speech-player", daemon=True)
        self._thread.start()

    def speak(self, request: SpeechRequest) -> None:
        self._requests.put(request)

    def stop(self) -> list[str]:
        stopped: list[str] = []
        with self._lock:
            self._stop_generation += 1
            if self._current is not None:
                stopped.append(self._current.speech_id)
            while True:
                try:
                    queued = self._requests.get_nowait()
                except queue.Empty:
                    break
                if queued is not None:
                    stopped.append(queued.speech_id)
                    self._emit("speak.finished", {"id": queued.speech_id, "reason": "stopped"})
            if self._socket is not None:
                self._socket.close()
                self._socket = None
            self._timeline.stop(self._clock())
        return stopped

    def close(self) -> None:
        self.stop()
        self._requests.put(None)

    def _run(self) -> None:
        while (request := self._requests.get()) is not None:
            with self._lock:
                self._current = request
                generation = self._stop_generation
            try:
                self._play(request, generation)
                reason = "done"
            except _StoppedError:
                reason = "stopped"
            except VoiceNotInstalledError as error:
                reason = "failed"
                self._emit(
                    "error",
                    {
                        "code": "voice.notInstalled",
                        "message": str(error),
                        "speechId": request.speech_id,
                    },
                )
            except Exception as error:
                reason = "failed"
                self._emit(
                    "error",
                    {"code": "speech.failed", "message": str(error), "speechId": request.speech_id},
                )
            with self._lock:
                self._current = None
                if self._socket is not None:
                    self._socket.close()
                    self._socket = None
            self._emit(
                "speak.finished",
                {
                    "id": request.speech_id,
                    "reason": reason,
                    "playsUntil": round(self._timeline.playing_until() * 1000),
                },
            )

    def _check(self, generation: int) -> None:
        if generation != self._stop_generation:
            raise _StoppedError

    def _play(self, request: SpeechRequest, generation: int) -> None:
        speaker = self._kokoro.speaker(KOKORO_READY_TIMEOUT_SECONDS)
        settings = self._settings()
        rate = settings.playback_sample_rate
        connection: socket.socket | None = None
        sentences = speaker.speak(
            request.text,
            voice=request.voice,
            wording=SpeechWording(
                foreign_terms=settings.foreign_terms_for(request.voice),
                keep_words=(settings.name,),
            ),
            speed=lambda: engine_speed(
                request.voice,
                request.rate if request.rate is not None else self._settings().speech_rate,
            ),
        )
        for index, spoken in enumerate(sentences):
            self._check(generation)
            pcm: Pcm = resample(spoken.pcm, rate)
            if connection is None:
                connection = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
                connection.connect(str(self._playback_path))
                connection.sendall(
                    stream_header(request.speech_id, rate, header=settings.playback_header)
                )
                with self._lock:
                    self._check(generation)
                    self._socket = connection
            self._timeline.extend(request.speech_id, self._clock(), pcm.seconds)
            try:
                connection.sendall(pcm.samples.astype("<i2").tobytes())
            except OSError as error:
                self._check(generation)
                raise RuntimeError(f"playback socket refused the audio: {error}") from error
            if index == 0:
                self._emit("speak.started", {"id": request.speech_id, "sampleRate": rate})
            self._emit(
                "speak.sentence",
                {
                    "id": request.speech_id,
                    "index": index,
                    "text": spoken.sentence,
                    "spoken": spoken.spoken,
                    "seconds": round(pcm.seconds, 3),
                },
            )
        self._check(generation)
        if connection is not None:
            connection.shutdown(socket.SHUT_WR)
