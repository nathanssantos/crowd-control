import socket
import threading
import time
from collections.abc import Callable
from pathlib import Path

import numpy as np

from assistant_voice.process.engine import VoiceEngine

Emit = Callable[[str, dict[str, object]], None]
RECONNECT_SECONDS = 0.2
READ_BYTES = 8192


class CaptureReader:
    def __init__(self, capture_path: Path, engine: VoiceEngine, emit: Emit) -> None:
        self._capture_path = capture_path
        self._engine = engine
        self._emit = emit
        self._stopping = threading.Event()
        self.connected = False
        self._thread = threading.Thread(target=self._run, name="capture-reader", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        self._stopping.set()

    def _run(self) -> None:
        while not self._stopping.is_set():
            try:
                connection = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
                connection.connect(str(self._capture_path))
            except OSError:
                time.sleep(RECONNECT_SECONDS)
                continue
            self._read(connection)

    def _read(self, connection: socket.socket) -> None:
        self.connected = True
        self._engine.reset_stream()
        self._emit("audio.capture", {"connected": True, "path": str(self._capture_path)})
        connection.settimeout(0.5)
        leftover = b""
        try:
            while not self._stopping.is_set():
                try:
                    chunk = connection.recv(READ_BYTES)
                except TimeoutError:
                    continue
                if not chunk:
                    break
                arrival = time.time()
                data = leftover + chunk
                usable = len(data) - len(data) % 2
                leftover = data[usable:]
                if usable:
                    self._engine.on_audio(
                        np.frombuffer(data[:usable], dtype="<i2").astype(np.int16), arrival
                    )
        except OSError:
            pass
        finally:
            connection.close()
            self.connected = False
            self._emit("audio.capture", {"connected": False, "path": str(self._capture_path)})
