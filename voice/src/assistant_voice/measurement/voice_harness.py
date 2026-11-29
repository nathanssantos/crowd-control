import contextlib
import itertools
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

from assistant_voice.audio import Pcm, concatenate, read_wav, silence, write_wav
from assistant_voice.measurement.render import render_macos, trim_silence
from assistant_voice.paths import REPOSITORY_DIR

HELPER_PACKAGE = REPOSITORY_DIR / "native" / "helper"
HELPER_BINARY = HELPER_PACKAGE / ".build" / "debug" / "crowd-control-helper"
SOCKET_WAIT_SECONDS = 15.0
VOICE_START_SECONDS = 90.0


def uptime_ns() -> int:
    return time.clock_gettime_ns(time.CLOCK_UPTIME_RAW)


def locate_helper_binary() -> Path:
    override = os.environ.get("CROWD_CONTROL_HELPER_BINARY")
    if override:
        return Path(override)
    if not HELPER_BINARY.exists():
        subprocess.run(
            ["swift", "build", "--product", "crowd-control-helper"],  # noqa: S607 -- the developer's own Swift toolchain, from the PATH
            cwd=HELPER_PACKAGE,
            check=True,
        )
    return HELPER_BINARY


def short_directory(label: str) -> Path:
    return Path(tempfile.mkdtemp(prefix=f"ccv-{label}-", dir="/tmp"))


def wait_for(path: Path, timeout: float, alive: Callable[[], bool]) -> None:
    deadline = time.monotonic() + timeout
    while not path.exists():
        if not alive():
            raise RuntimeError(f"process exited before {path} appeared")
        if time.monotonic() > deadline:
            raise TimeoutError(f"{path} did not appear in {timeout} s")
        time.sleep(0.02)


def object_field(message: dict[str, object], key: str) -> dict[str, object]:
    value = message.get(key)
    if not isinstance(value, dict):
        raise TypeError(f"{key} is not a JSON object in {message}")
    return value


def integer_field(message: dict[str, object], key: str) -> int:
    value = message.get(key)
    if isinstance(value, bool) or not isinstance(value, int):
        raise TypeError(f"{key} is not an integer in {message}")
    return value


def _event_matches(
    message: dict[str, object], name: str, where: Callable[[dict[str, object]], bool]
) -> bool:
    data = message.get("data", {})
    return message.get("event") == name and isinstance(data, dict) and where(data)


@dataclass
class Received:
    message: dict[str, object]
    uptime_ns: int


class LineClient:
    def __init__(self, path: Path) -> None:
        self._socket = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self._socket.connect(str(path))
        self._messages: list[Received] = []
        self._condition = threading.Condition()
        self._ids = itertools.count(1)
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self) -> None:
        buffer = b""
        while True:
            try:
                chunk = self._socket.recv(65536)
            except OSError:
                return
            if not chunk:
                return
            buffer += chunk
            while b"\n" in buffer:
                line, buffer = buffer.split(b"\n", 1)
                received = Received(json.loads(line), uptime_ns())
                with self._condition:
                    self._messages.append(received)
                    self._condition.notify_all()

    def send(self, command: str, params: dict[str, object] | None = None) -> str:
        request_id = f"r{next(self._ids)}"
        line = json.dumps({"id": request_id, "command": command, "params": params or {}}) + "\n"
        self._socket.sendall(line.encode())
        return request_id

    def request(
        self, command: str, params: dict[str, object] | None = None, timeout: float = 30.0
    ) -> dict[str, object]:
        request_id = self.send(command, params)
        received = self.wait(lambda message: message.get("id") == request_id, timeout)
        return received.message

    def wait(
        self, predicate: Callable[[dict[str, object]], bool], timeout: float, after: int = 0
    ) -> Received:
        deadline = time.monotonic() + timeout
        with self._condition:
            while True:
                for received in self._messages:
                    if received.uptime_ns >= after and predicate(received.message):
                        return received
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    names = [
                        m.message.get("event", m.message.get("id")) for m in self._messages[-20:]
                    ]
                    raise TimeoutError(f"no matching message in {timeout} s; last: {names}")
                self._condition.wait(remaining)

    def wait_event(
        self,
        name: str,
        timeout: float,
        *,
        after: int = 0,
        where: Callable[[dict[str, object]], bool] = lambda _: True,
    ) -> Received:
        return self.wait(lambda message: _event_matches(message, name, where), timeout, after)

    def events(self, name: str, after: int = 0) -> list[Received]:
        with self._condition:
            return [
                m for m in self._messages if m.message.get("event") == name and m.uptime_ns >= after
            ]

    def close(self) -> None:
        self._socket.close()


@dataclass
class HelperRun:
    directory: Path
    binary: Path
    process: subprocess.Popen[bytes] | None = None
    control: LineClient | None = None

    def start(self, capture_file: Path) -> LineClient:
        self.directory.mkdir(parents=True, exist_ok=True)
        log = (self.directory / "helper.log").open("ab")
        self.process = subprocess.Popen(
            [
                str(self.binary),
                "--data-dir",
                str(self.directory),
                "--test-mode",
                "--capture-file",
                str(capture_file),
                "--playback-sink",
                str(self.directory / "sink.wav"),
            ],
            stdout=log,
            stderr=log,
        )
        process = self.process
        wait_for(
            self.directory / "playback.sock", SOCKET_WAIT_SECONDS, lambda: process.poll() is None
        )
        self.control = LineClient(self.directory / "control.sock")
        return self.control

    def stop(self) -> None:
        if self.control is not None:
            with contextlib.suppress(OSError, TimeoutError):
                self.control.request("helper.quit", timeout=5)
            self.control.close()
            self.control = None
        if self.process is not None:
            try:
                self.process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait()
            self.process = None


@dataclass
class VoiceRun:
    data_directory: Path
    helper_directory: Path
    process: subprocess.Popen[bytes] | None = None
    client: LineClient | None = None
    environment: dict[str, str] = field(default_factory=dict)

    def start(self) -> LineClient:
        log = (self.data_directory / "voice-process.log").open("ab")
        self.process = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "assistant_voice.process.main",
                "--data-dir",
                str(self.data_directory),
                "--helper-dir",
                str(self.helper_directory),
                "--owner-pid",
                str(os.getpid()),
            ],
            stdout=log,
            stderr=log,
            env={**os.environ, **self.environment},
        )
        process = self.process
        wait_for(
            self.data_directory / "voice.sock", VOICE_START_SECONDS, lambda: process.poll() is None
        )
        self.client = LineClient(self.data_directory / "voice.sock")
        return self.client

    def wait_until_ready(self, timeout: float = VOICE_START_SECONDS) -> None:
        if self.client is None:
            raise RuntimeError("voice process is not running")
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            models = object_field(
                object_field(self.client.request("voice.hello"), "result"), "models"
            )
            if models["whisperSmall"] == "ready" and models["kokoro"] == "ready":
                return
            time.sleep(0.1)
        raise TimeoutError("voice process models did not get ready")

    def stop(self) -> None:
        if self.client is not None:
            with contextlib.suppress(OSError, TimeoutError):
                self.client.request("voice.quit", timeout=5)
            self.client.close()
            self.client = None
        if self.process is not None:
            try:
                self.process.wait(timeout=15)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait()
            self.process = None


@dataclass(frozen=True)
class SpokenFile:
    path: Path
    segments: tuple[tuple[float, float], ...]


def spoken_file(
    directory: Path, name: str, parts: list[str | float], *, voice: str = "Eddy"
) -> SpokenFile:
    pieces: list[Pcm] = []
    segments: list[tuple[float, float]] = []
    position = 0.0
    for index, part in enumerate(parts):
        if isinstance(part, float):
            piece = silence(part)
        else:
            clip_path = directory / f"{name}-{index}.wav"
            render_macos(part, voice, "pt", path=clip_path)
            piece = trim_silence(read_wav(clip_path))
            segments.append((position, position + piece.seconds))
        pieces.append(piece)
        position += piece.seconds
    path = directory / f"{name}.wav"
    write_wav(path, concatenate(pieces))
    return SpokenFile(path, tuple(segments))


@dataclass
class VoiceRig:
    root: Path = field(default_factory=lambda: short_directory("rig"))
    helper: HelperRun | None = None
    voice: VoiceRun | None = None

    def __post_init__(self) -> None:
        (self.root / "h").mkdir()
        (self.root / "v").mkdir(mode=0o700)
        (self.root / "audio").mkdir()
        self.helper = HelperRun(self.root / "h", locate_helper_binary())
        self.voice = VoiceRun(self.root / "v", self.root / "h")

    @property
    def audio_dir(self) -> Path:
        return self.root / "audio"

    def start_voice(self) -> LineClient:
        if self.voice is None:
            raise RuntimeError("the voice process was not set up")
        client = self.voice.start()
        self.voice.wait_until_ready()
        return client

    def voice_client(self) -> LineClient:
        if self.voice is None or self.voice.client is None:
            raise RuntimeError("the voice process is not running")
        return self.voice.client

    def voice_pid(self) -> int:
        if self.voice is None or self.voice.process is None:
            raise RuntimeError("the voice process is not running")
        return self.voice.process.pid

    def play_as_microphone(self, spoken: SpokenFile) -> tuple[LineClient, int]:
        if self.helper is None or self.voice is None or self.voice.client is None:
            raise RuntimeError("the helper and the voice process must be running")
        self.helper.stop()
        marker = uptime_ns()
        control = self.helper.start(spoken.path)
        self.voice.client.wait_event(
            "audio.capture", 10, after=marker, where=lambda data: data.get("connected") is True
        )
        reply = control.request("capture.start")
        if not reply.get("ok"):
            raise RuntimeError(f"capture.start failed: {reply}")
        return control, integer_field(object_field(reply, "result"), "startedAtUptimeNs")

    def close(self) -> None:
        if self.voice is not None:
            self.voice.stop()
        if self.helper is not None:
            self.helper.stop()
        shutil.rmtree(self.root, ignore_errors=True)


def seconds_to_ns(seconds: float) -> int:
    return round(seconds * 1e9)
