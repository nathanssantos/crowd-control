import json
import time
from dataclasses import dataclass

PROTOCOL_VERSION = 1
MAXIMUM_LINE_BYTES = 1024 * 1024


class CommandError(Exception):
    def __init__(self, code: str, message: str, **details: object) -> None:
        super().__init__(message)
        self.code = code
        self.details = details


@dataclass(frozen=True)
class Command:
    request_id: object
    name: str
    params: dict[str, object]


def parse_command(line: bytes) -> Command:
    if len(line) > MAXIMUM_LINE_BYTES:
        raise CommandError(
            "request.lineTooLong", f"lines are limited to {MAXIMUM_LINE_BYTES} bytes"
        )
    try:
        message = json.loads(line)
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise CommandError("request.invalidJSON", str(error)) from error
    if not isinstance(message, dict):
        raise CommandError("request.invalidJSON", "a command is a JSON object")
    name = message.get("command")
    if not isinstance(name, str) or not name:
        raise CommandError(
            "request.missingCommand", "the command field is missing", requestId=message.get("id")
        )
    params = message.get("params", {})
    if not isinstance(params, dict):
        raise CommandError(
            "request.invalidParams", "params must be an object", requestId=message.get("id")
        )
    return Command(message.get("id"), name, params)


def epoch_milliseconds(moment: float | None = None) -> int:
    return round((time.time() if moment is None else moment) * 1000)


def encode(message: dict[str, object]) -> bytes:
    return (json.dumps(message, ensure_ascii=False, separators=(",", ":")) + "\n").encode()


def success(request_id: object, result: dict[str, object]) -> bytes:
    return encode({"id": request_id, "ok": True, "result": result})


def failure(request_id: object, error: CommandError) -> bytes:
    body: dict[str, object] = {"code": error.code, "message": str(error)}
    body.update({key: value for key, value in error.details.items() if key != "requestId"})
    return encode({"id": request_id, "ok": False, "error": body})


def event(name: str, data: dict[str, object], moment: float | None = None) -> bytes:
    return encode({"event": name, "at": epoch_milliseconds(moment), "data": data})
