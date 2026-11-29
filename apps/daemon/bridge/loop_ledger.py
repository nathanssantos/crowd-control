from __future__ import annotations

import contextlib
import importlib.util
import io
import json
import re
import sys
import time
from collections.abc import Callable
from pathlib import Path
from typing import Protocol, TypedDict, cast

SCHEMA_VERSION = 1
LOOPS_DIRECTORY = Path(".claude") / "loops"
LEDGER_SUFFIX = ".md"
QUESTIONS_TITLE = re.compile(r"^## (?:Questions|Perguntas)\b.*$", re.M)
NEXT_TITLE = re.compile(r"^## ", re.M)
EMPTY_MARKS = {"", "—", "–", "-"}
TRUE_MARKS = {"sim", "yes", "true"}
LINK = re.compile(r"https?://[^\s)>\]]+")
QUESTION_COLUMNS = 5
UTC_STAMP = "%Y-%m-%dT%H:%M:%SZ"


class LedgerRow(TypedDict):
    n: str
    item: str
    state: str
    lane: str
    deps: list[str]
    bad_deps: list[str]


class ModeLimits(TypedDict):
    dev_total: int | None
    dev_per_lane: int | None
    reviewers: int | None


class Ledger(Protocol):
    MODE_LIMITS: dict[str, ModeLimits]

    def split_cells(self, line: str) -> list[str]: ...

    def field(self, text: str, name: str) -> str | None: ...

    def set_field(self, text: str, name: str, value: str) -> str: ...

    def mode_of(self, text: str) -> str: ...

    def read(self, scope: str) -> str: ...

    def write(self, scope: str, text: str) -> None: ...

    def now(self) -> str: ...

    def items(self, text: str) -> list[LedgerRow]: ...

    def ready_items(self, rows: list[LedgerRow], mode: str) -> list[LedgerRow]: ...

    def stuck_items(self, rows: list[LedgerRow]) -> dict[str, list[str]]: ...

    def unreadable_lines(self, text: str) -> list[str]: ...

    def mark(self, scope: str, number: str, new_state: str) -> None: ...

    def pause(self, scope: str, question: str) -> None: ...

    def resume(self, scope: str) -> None: ...

    def set_mode(self, scope: str, raw: str) -> None: ...


def load_ledger(skill_directory: str) -> Ledger:
    sys.path.insert(0, skill_directory)
    spec = importlib.util.spec_from_file_location(
        "crowd_control_loop_ledger", str(Path(skill_directory) / "ledger.py")
    )
    if spec is None or spec.loader is None:
        raise ImportError(f"no ledger.py in {skill_directory}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return cast(Ledger, module)


def none_if_empty(value: str | None) -> str | None:
    if value is None or value.strip() in EMPTY_MARKS:
        return None
    return value.strip()


def link_or_none(value: str | None) -> str | None:
    found = LINK.search(value or "")
    return found.group(0) if found else None


def title_of(text: str, scope: str) -> str:
    first = text.splitlines()[0] if text else ""
    return first.lstrip("#").strip() or scope


PAUSE_NOTE_MARK = "Q"


def questions_of(ledger: Ledger, text: str) -> list[dict[str, object]]:
    title = QUESTIONS_TITLE.search(text)
    if not title:
        return []
    body = text[title.end() :]
    following = NEXT_TITLE.search(body)
    lines = [
        line
        for line in body[: following.start() if following else len(body)].splitlines()
        if line.strip().startswith("|")
    ]
    found: list[dict[str, object]] = []
    for line in lines[2:]:
        cells = ledger.split_cells(line)
        if len(cells) < QUESTION_COLUMNS:
            continue
        found.append(
            {
                "pauseNote": cells[0].strip() == PAUSE_NOTE_MARK,
                "text": cells[1],
                "blocking": cells[2].strip().lower() in TRUE_MARKS,
                "askedAt": none_if_empty(cells[3]),
                "answeredAt": none_if_empty(cells[4]),
            }
        )
    return found


def counts_of(rows: list[LedgerRow]) -> dict[str, int]:
    return {
        "done": len([row for row in rows if row["state"] == "done"]),
        "open": len([row for row in rows if row["state"] == "open"]),
        "inProgress": len([row for row in rows if row["state"] == "in progress"]),
        "blocked": len([row for row in rows if row["state"].startswith("blocked")]),
        "dropped": len([row for row in rows if row["state"] == "dropped"]),
    }


def header_of(ledger: Ledger, scope: str, text: str) -> dict[str, object]:
    return {
        "scope": scope,
        "title": title_of(text, scope),
        "status": none_if_empty(ledger.field(text, "status")),
        "mode": ledger.mode_of(text),
        "lastTick": none_if_empty(ledger.field(text, "last tick")),
        "reportUrl": link_or_none(ledger.field(text, "report")),
        "liveTickSeconds": getattr(ledger, "LIVE_TICK_SECONDS", None),
    }


def modified_at(scope: str) -> str:
    return time.strftime(UTC_STAMP, time.gmtime(ledger_path(scope).stat().st_mtime))


def ledger_path(scope: str) -> Path:
    return LOOPS_DIRECTORY / (scope + LEDGER_SUFFIX)


def ledger_names() -> list[str]:
    if not LOOPS_DIRECTORY.is_dir():
        return []
    return sorted(path.name for path in LOOPS_DIRECTORY.iterdir())


def list_loops(ledger: Ledger) -> dict[str, object]:
    loops: list[dict[str, object]] = []
    unreadable: list[str] = []
    for name in ledger_names():
        if not name.endswith(LEDGER_SUFFIX) or not (LOOPS_DIRECTORY / name).is_file():
            continue
        scope = name[: -len(LEDGER_SUFFIX)]
        try:
            text = ledger.read(scope)
            summary = header_of(ledger, scope, text)
            summary["updatedAt"] = modified_at(scope)
            summary["counts"] = counts_of(ledger.items(text))
            loops.append(summary)
        except Exception:  # noqa: BLE001 -- the skill's parser may raise anything on a ledger it cannot read, and that ledger is listed as unreadable
            unreadable.append(scope)
    loops.sort(key=lambda loop: str(loop["updatedAt"]), reverse=True)
    return {"schemaVersion": SCHEMA_VERSION, "loops": loops, "unreadable": unreadable}


def limits_of(ledger: Ledger, mode: str) -> dict[str, int | None]:
    limits = ledger.MODE_LIMITS[mode]
    return {
        "devTotal": limits["dev_total"],
        "devPerLane": limits["dev_per_lane"],
        "reviewers": limits["reviewers"],
    }


def show_loop(ledger: Ledger, scope: str) -> dict[str, object]:
    text = ledger.read(scope)
    rows = ledger.items(text)
    mode = ledger.mode_of(text)
    shown = header_of(ledger, scope, text)
    shown.update(
        {
            "schemaVersion": SCHEMA_VERSION,
            "limits": limits_of(ledger, mode),
            "modes": [
                {"name": name, "limits": limits_of(ledger, name)} for name in ledger.MODE_LIMITS
            ],
            "startedAt": none_if_empty(ledger.field(text, "started")),
            "endedAt": none_if_empty(ledger.field(text, "ended")),
            "items": [
                {
                    "number": row["n"],
                    "title": row["item"],
                    "state": row["state"],
                    "lane": row["lane"],
                    "deps": row["deps"],
                    "badDeps": row["bad_deps"],
                }
                for row in rows
            ],
            "ready": [row["n"] for row in ledger.ready_items(rows, mode)],
            "stuck": ledger.stuck_items(rows),
            "unreadableLines": len(ledger.unreadable_lines(text)),
            "questions": questions_of(ledger, text),
        }
    )
    return shown


def quietly(change: Callable[..., object], *arguments: str) -> str | None:
    said = io.StringIO()
    try:
        with contextlib.redirect_stdout(said):
            change(*arguments)
    except SystemExit as refusal:
        return str(refusal.code) if refusal.code not in (None, 0) else None
    return None


def set_status(ledger: Ledger, scope: str, status: str) -> dict[str, object]:
    text = ledger.read(scope)
    text = ledger.set_field(text, "status", status)
    if status == "DONE" and none_if_empty(ledger.field(text, "ended")) is None:
        text = ledger.set_field(text, "ended", ledger.now())
    ledger.write(scope, text)
    return show_loop(ledger, scope)


def run_by_the_skill(
    ledger: Ledger, scope: str, change: Callable[..., object], *arguments: str
) -> dict[str, object]:
    refused = quietly(change, scope, *arguments)
    return {"refused": refused} if refused else show_loop(ledger, scope)


def main() -> None:
    skill_directory, action = sys.argv[1], sys.argv[2]
    ledger = load_ledger(skill_directory)
    if action == "list":
        result = list_loops(ledger)
    elif action == "mark":
        result = run_by_the_skill(ledger, sys.argv[3], ledger.mark, sys.argv[4], sys.argv[5])
    elif action == "status":
        result = set_status(ledger, sys.argv[3], sys.argv[4])
    elif action == "pause":
        result = run_by_the_skill(ledger, sys.argv[3], ledger.pause, sys.argv[4])
    elif action == "resume":
        result = run_by_the_skill(ledger, sys.argv[3], ledger.resume)
    elif action == "mode":
        result = run_by_the_skill(ledger, sys.argv[3], ledger.set_mode, sys.argv[4])
    else:
        result = show_loop(ledger, sys.argv[3])
    json.dump(result, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main()
