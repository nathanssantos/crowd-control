import contextlib
import importlib.util
import io
import json
import os
import sys

sys.dont_write_bytecode = True

HIDDEN = "•••"
SHORTEST_SECRET = 6
MS_PER_HOUR = 3600000
CANNOT_DELETE = "a skill de horas deste projeto ainda não sabe apagar"

secrets_in_use = set()


def load_module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def text_or_none(value):
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def quietly(call):
    with contextlib.redirect_stdout(io.StringIO()), contextlib.suppress(SystemExit, Exception):
        return call()
    return None


def remember_the_secret(log_time):
    if not hasattr(log_time, "load_config") or not hasattr(log_time, "token"):
        return
    resolved = quietly(log_time.load_config)
    if not resolved:
        return
    root, tracking = resolved
    value = quietly(lambda: log_time.token(root, tracking.get("secret") or {}))
    if value:
        secrets_in_use.add(value)


def told_by(log_time, script, arguments):
    said = io.StringIO()
    sys.argv = [script, *arguments]
    with contextlib.redirect_stdout(said), contextlib.suppress(SystemExit):
        log_time.main()
    return json.loads(said.getvalue())


def knows(log_time, script, command):
    sys.argv = [script, command, "--help"]
    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
        try:
            log_time.main()
        except SystemExit as stop:
            return stop.code in (0, None)
        except Exception:
            return False
    return False


def entry_shown(entry):
    return {"id": text_or_none(entry.get("id")), "at": text_or_none(entry.get("start")),
            "hours": entry["hours"], "description": entry.get("description") or ""}


def entry_arguments(card, hours, description, start):
    arguments = ["log", f"--card={card}", f"--hours={hours}", f"--description={description}"]
    return arguments if start == "-" else [*arguments, f"--start={start}"]


def deletion(log_time, script, action, card, entry):
    if not knows(log_time, script, "delete"):
        return {"refused": CANNOT_DELETE}
    dry_run = ["--dry-run"] if action == "delete-preview" else []
    told = told_by(log_time, script, ["delete", f"--card={card}", f"--entry={entry}", *dry_run])
    if "error" in told:
        return {"refused": told["error"]}
    if action == "delete-preview":
        return {"hoursCard": str(told.get("card") or card), "entry": entry_shown(told["entry"])}
    return {"deleted": bool(told.get("deleted")), "entry": entry_shown(told["entry"])}


def answer(arguments):
    log_time_directory, action = arguments[0], arguments[1]
    script = os.path.join(log_time_directory, "log_time.py")
    log_time = load_module("crowd_control_log_time", script)
    remember_the_secret(log_time)
    if action in ("delete-preview", "delete"):
        return deletion(log_time, script, action, arguments[2], arguments[3])
    if action == "cards":
        told = told_by(log_time, script, ["cards", f"--search={arguments[2]}"])
        if "error" in told:
            return {"refused": told["error"]}
        return {"cards": [{"id": str(card["id"]), "name": card.get("name") or "",
                           "status": text_or_none(card.get("status")), "url": text_or_none(card.get("url"))}
                          for card in told.get("cards") or []]}
    card, hours, description, start = arguments[2:6]
    if action == "preview":
        told = told_by(log_time, script, [*entry_arguments(card, hours, description, start), "--dry-run"])
        if "error" in told:
            return {"refused": told["error"]}
        body = told.get("body") or {}
        return {"hoursCard": str(body.get("tid") or card),
                "hours": round(int(body.get("duration") or 0) / MS_PER_HOUR, 2),
                "description": body.get("description") or "",
                "start": text_or_none(told.get("start")),
                "alreadyLogged": [entry_shown(entry) for entry in told.get("already_logged") or []],
                "canDelete": knows(log_time, script, "delete")}
    if action == "log":
        told = told_by(log_time, script, entry_arguments(card, hours, description, start))
        if "error" in told:
            return {"refused": told["error"]}
        entry = told.get("entry")
        return {"logged": bool(told.get("logged")),
                "entry": entry_shown(entry) if isinstance(entry, dict) and "hours" in entry else None}
    raise ValueError("unknown action: %s" % action)


def without_secrets(text):
    long_enough = [value for value in secrets_in_use if len(value) >= SHORTEST_SECRET]
    for value in sorted(long_enough, key=len, reverse=True):
        text = text.replace(value, HIDDEN).replace(json.dumps(value, ensure_ascii=False)[1:-1], HIDDEN)
    return text


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            result = answer(sys.argv[1:])
    except Exception as error:
        result = {"failed": "%s: %s" % (type(error).__name__, error)}
    sys.stdout.write(without_secrets(json.dumps(result, ensure_ascii=False)))


if __name__ == "__main__":
    main()
