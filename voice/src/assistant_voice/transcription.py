import json
import socket
import subprocess
import time
import urllib.error
import urllib.request
import uuid
from dataclasses import dataclass
from pathlib import Path

import psutil

from assistant_voice.audio import Pcm, require_speech_rate, wav_bytes
from assistant_voice.models import WHISPER_LARGE, ModelFile
from assistant_voice.paths import whisper_server_binary

TRANSCRIPTION_LANGUAGE = "pt"
SERVER_HOST = "127.0.0.1"
STARTUP_TIMEOUT_SECONDS = 120.0
REQUEST_TIMEOUT_SECONDS = 120.0
DEFAULT_THREADS = 4
SERVER_EXECUTABLE = "whisper-server"
PARENT_WATCHDOG = (
    "/bin/sh",
    "-c",
    (
        '"$@" & child=$!; trap \'kill "$child" 2>/dev/null; exit 0\' TERM INT HUP; '
        'read -r ignored; kill "$child" 2>/dev/null; wait "$child"'
    ),
    "whisper-watchdog",
)


@dataclass(frozen=True)
class Transcript:
    text: str
    seconds: float
    detected_language: str = ""
    detected_language_probability: float = 0.0
    lowest_average_log_probability: float = 0.0
    highest_no_speech_probability: float = 0.0


def _number(value: object) -> float:
    return float(value) if isinstance(value, (int, float, str)) and value else 0.0


def transcript_from(payload: dict[str, object], seconds: float) -> Transcript:
    raw_segments = payload.get("segments")
    listed = raw_segments if isinstance(raw_segments, list) else []
    segments = [segment for segment in listed if isinstance(segment, dict)]
    log_probabilities = [
        float(segment["avg_logprob"]) for segment in segments if "avg_logprob" in segment
    ]
    no_speech = [
        float(segment["no_speech_prob"]) for segment in segments if "no_speech_prob" in segment
    ]
    return Transcript(
        text=" ".join(str(payload.get("text", "")).split()),
        seconds=seconds,
        detected_language=str(payload.get("detected_language", "")),
        detected_language_probability=_number(payload.get("detected_language_probability")),
        lowest_average_log_probability=min(log_probabilities, default=0.0),
        highest_no_speech_probability=max(no_speech, default=0.0),
    )


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.bind((SERVER_HOST, 0))
        return int(probe.getsockname()[1])


def multipart_body(
    fields: dict[str, str], file_field: str, *, file_name: str, file_content: bytes
) -> tuple[bytes, str]:
    boundary = f"----assistant-voice-{uuid.uuid4().hex}"
    lines: list[bytes] = []
    for name, value in fields.items():
        lines += [
            f"--{boundary}".encode(),
            f'Content-Disposition: form-data; name="{name}"'.encode(),
            b"",
            value.encode(),
        ]
    lines += [
        f"--{boundary}".encode(),
        f'Content-Disposition: form-data; name="{file_field}"; filename="{file_name}"'.encode(),
        b"Content-Type: audio/wav",
        b"",
        file_content,
        f"--{boundary}--".encode(),
        b"",
    ]
    return b"\r\n".join(lines), f"multipart/form-data; boundary={boundary}"


class WhisperServer:
    def __init__(
        self,
        model: ModelFile = WHISPER_LARGE,
        *,
        threads: int = DEFAULT_THREADS,
        command_prefix: tuple[str, ...] = (),
        log_path: Path | None = None,
    ) -> None:
        self.model = model
        self.port = free_port()
        self.load_seconds = 0.0
        self._threads = threads
        self._command_prefix = command_prefix
        self._log_path = log_path
        self._process: subprocess.Popen[bytes] | None = None

    @property
    def process(self) -> subprocess.Popen[bytes]:
        if self._process is None:
            raise RuntimeError("whisper server is not running")
        return self._process

    def start(self) -> "WhisperServer":
        command = [
            *PARENT_WATCHDOG,
            *self._command_prefix,
            str(whisper_server_binary()),
            "--model",
            str(self.model.path),
            "--language",
            TRANSCRIPTION_LANGUAGE,
            "--host",
            SERVER_HOST,
            "--port",
            str(self.port),
            "--threads",
            str(self._threads),
            "--no-timestamps",
        ]
        log = self._log_path.open("wb") if self._log_path else subprocess.DEVNULL
        started = time.monotonic()
        self._process = subprocess.Popen(
            command, stdin=subprocess.PIPE, stdout=log, stderr=subprocess.STDOUT
        )
        self._wait_until_ready(started)
        self.load_seconds = time.monotonic() - started
        return self

    def _wait_until_ready(self, started: float) -> None:
        while time.monotonic() - started < STARTUP_TIMEOUT_SECONDS:
            if self.process.poll() is not None:
                raise RuntimeError(f"whisper server exited with {self.process.returncode}")
            try:
                with urllib.request.urlopen(f"http://{SERVER_HOST}:{self.port}/", timeout=1):
                    return
            except (urllib.error.URLError, ConnectionError, TimeoutError):
                time.sleep(0.05)
        self.stop()
        raise TimeoutError("whisper server did not start in time")

    def transcribe(
        self,
        pcm: Pcm,
        *,
        prompt: str = "",
        language: str = TRANSCRIPTION_LANGUAGE,
        details: bool = False,
    ) -> Transcript:
        fields = {
            "response_format": "verbose_json" if details else "json",
            "language": language,
            "temperature": "0.0",
        }
        if prompt:
            fields["prompt"] = prompt
        body, content_type = multipart_body(
            fields,
            "file",
            file_name="speech.wav",
            file_content=wav_bytes(require_speech_rate(pcm)),
        )
        request = urllib.request.Request(
            f"http://{SERVER_HOST}:{self.port}/inference",
            data=body,
            headers={"Content-Type": content_type},
            method="POST",
        )
        started = time.monotonic()
        with urllib.request.urlopen(request, timeout=REQUEST_TIMEOUT_SECONDS) as response:  # noqa: S310 -- the request goes to the local whisper server this class started on the loopback address
            payload = json.loads(response.read())
        return transcript_from(payload, time.monotonic() - started)

    def server_process(self) -> psutil.Process:
        for child in psutil.Process(self.process.pid).children(recursive=True):
            if child.name().startswith(SERVER_EXECUTABLE):
                return child
        raise RuntimeError("whisper server process not found")

    def pids(self) -> list[int]:
        if self._process is None:
            return []
        try:
            return [
                self._process.pid,
                *(
                    child.pid
                    for child in psutil.Process(self._process.pid).children(recursive=True)
                ),
            ]
        except psutil.NoSuchProcess:
            return []

    def stop(self) -> None:
        if self._process is None:
            return
        try:
            for child in psutil.Process(self._process.pid).children(recursive=True):
                child.terminate()
        except psutil.NoSuchProcess:
            pass
        if self._process.stdin is not None:
            self._process.stdin.close()
        try:
            self._process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            self._process.kill()
            self._process.wait()
        self._process = None

    def __enter__(self) -> "WhisperServer":
        return self.start()

    def __exit__(self, *_: object) -> None:
        self.stop()
