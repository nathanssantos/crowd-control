import os
import socket
import threading
from collections.abc import Callable
from pathlib import Path

from assistant_voice.process.messages import (
    MAXIMUM_LINE_BYTES,
    Command,
    CommandError,
    failure,
    parse_command,
    success,
)

Handler = Callable[[Command], dict[str, object]]


class ControlServer:
    def __init__(self, path: Path, handler: Handler) -> None:
        self._path = path
        self._handler = handler
        self._clients: dict[socket.socket, threading.Lock] = {}
        self._clients_lock = threading.Lock()
        self._listener = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self._closing = threading.Event()

    def start(self) -> None:
        self._path.unlink(missing_ok=True)
        self._listener.bind(str(self._path))
        os.chmod(self._path, 0o600)
        self._listener.listen()
        threading.Thread(target=self._accept, name="control-accept", daemon=True).start()

    def broadcast(self, line: bytes) -> None:
        with self._clients_lock:
            clients = list(self._clients)
        for client in clients:
            self._send(client, line)

    def _send(self, client: socket.socket, line: bytes) -> None:
        with self._clients_lock:
            lock = self._clients.get(client)
        if lock is None:
            return
        try:
            with lock:
                client.sendall(line)
        except OSError:
            self._drop(client)

    def _drop(self, client: socket.socket) -> None:
        with self._clients_lock:
            self._clients.pop(client, None)
        client.close()

    def _accept(self) -> None:
        while not self._closing.is_set():
            try:
                client, _ = self._listener.accept()
            except OSError:
                return
            with self._clients_lock:
                self._clients[client] = threading.Lock()
            threading.Thread(
                target=self._serve, args=(client,), name="control-client", daemon=True
            ).start()

    def _serve(self, client: socket.socket) -> None:
        buffer = b""
        try:
            while chunk := client.recv(65536):
                buffer += chunk
                while b"\n" in buffer:
                    line, buffer = buffer.split(b"\n", 1)
                    if line.strip():
                        self._send(client, self._answer(line))
                if len(buffer) > MAXIMUM_LINE_BYTES:
                    buffer = b""
                    self._send(
                        client, failure(None, CommandError("request.lineTooLong", "line too long"))
                    )
        except OSError:
            pass
        finally:
            self._drop(client)

    def _answer(self, line: bytes) -> bytes:
        request_id: object = None
        try:
            command = parse_command(line)
            request_id = command.request_id
            return success(request_id, self._handler(command))
        except CommandError as error:
            return failure(error.details.get("requestId", request_id), error)
        except Exception as error:
            return failure(request_id, CommandError("internal", str(error)))

    def close(self) -> None:
        self._closing.set()
        self._listener.close()
        with self._clients_lock:
            clients = list(self._clients)
        for client in clients:
            client.close()
        self._path.unlink(missing_ok=True)
