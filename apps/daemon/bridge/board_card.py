import contextlib
import importlib.util
import inspect
import io
import json
import os
import sys
import unicodedata
import urllib.error

HERE = os.path.dirname(os.path.abspath(__file__))
HIDDEN = "•••"
SHORTEST_SECRET = 6
NOT_READ = "o provedor deste board não lê um card"

secrets_in_use = set()


def load_module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def folded(text):
    decomposed = unicodedata.normalize("NFD", (text or "").strip().lower())
    return "".join(letter for letter in decomposed if not unicodedata.combining(letter))


def same_column(one, other):
    return folded(one) == folded(other)


def text_or_none(value):
    if value is None:
        return None
    text = str(value).strip()
    return text or None


class Board:
    def __init__(self, skill_directory):
        sys.path.insert(0, skill_directory)
        sys.path.insert(0, os.path.join(skill_directory, "providers"))
        self.skill_directory = skill_directory
        self.config = load_module("config", os.path.join(skill_directory, "config.py"))
        sys.modules["config"] = self.config
        self.cfg = self.config.load()
        self.tasks = self.config.source(self.cfg, "tasks")
        self.provider = self.config.load_provider("tasks", self.tasks["provider"]) if self.tasks else None

    def secret(self, name):
        value = self.config.secret(self.cfg, (self.tasks or {}).get(name))
        if value:
            secrets_in_use.add(value)
        return value

    def email(self):
        return self.secret("email") or (self.tasks or {}).get("email_literal")

    def can(self, action):
        return hasattr(self.provider, action)

    def claim_path(self):
        return ((self.tasks or {}).get("claim") or {}).get("path") or []

    def mover(self):
        if not self.tasks:
            return "none", "board_not_configured"
        by_move = self.can("move_to")
        by_claim = self.can("claim") and len(self.claim_path()) > 1
        if not by_move and not by_claim:
            return "none", "provider_cannot_move"
        if not self.secret("write_secret"):
            return "none", "no_write_secret"
        return ("move" if by_move else "claim"), None

    def resolved(self, name, columns):
        if self.can("resolve_status") and columns:
            return self.provider.resolve_status(name, columns)
        return next((column for column in columns if same_column(column, name)), name)

    def rules(self, known):
        mover, blocked_by = self.mover()
        tasks = self.tasks or {}
        columns = known["columns"] or [name for name in tasks.get("statuses") or [] if name] or known["seen"]
        final = {folded(self.resolved(name, columns)) for name in tasks.get("final_statuses") or []}
        last_of_ours = self.resolved(tasks["terminal_status_for_us"], columns) if tasks.get("terminal_status_for_us") else None
        last_position = next((at for at, name in enumerate(columns) if last_of_ours and same_column(name, last_of_ours)), None)

        def closed(at, name):
            if folded(name) in final:
                return "final_status"
            if last_position is not None and at > last_position:
                return "past_the_last_of_ours"
            return None

        return {
            "columns": [{"name": name, "closed": closed(at, name)} for at, name in enumerate(columns)],
            "mover": mover,
            "claimPath": [self.resolved(name, columns) for name in self.claim_path()],
            "blockedBy": blocked_by,
        }

    def read_card(self, key):
        return self.provider.card(self.tasks, self.email(), self.secret("secret"), key)

    def status_now(self, key):
        if self.can("status_of"):
            return self.provider.status_of(self.tasks, self.email(), self.secret("write_secret"), key)["status"]
        return self.read_card(key).get("status")


def refused(code, status=None, reason=None, needs_fields=()):
    return {"state": "refused", "code": code, "status": status, "reason": reason, "needsFields": list(needs_fields)}


def destination_problem(rules, origin, destination):
    if rules["blockedBy"]:
        return rules["blockedBy"]
    if same_column(origin, destination):
        return "already_there"
    column = next((entry for entry in rules["columns"] if same_column(entry["name"], destination)), None)
    if column is None:
        return "unknown_column"
    if column["closed"]:
        return column["closed"]
    if rules["mover"] == "claim":
        path = [folded(name) for name in rules["claimPath"]]
        if folded(origin) not in path[:-1] or folded(destination) != path[-1]:
            return "outside_the_claim_path"
    return None


def reason_of(answer):
    return text_or_none(answer.get("stopped") or answer.get("reason"))


def check_move(board, known, key, origin, destination):
    rules = board.rules(known)
    problem = destination_problem(rules, origin, destination)
    if problem:
        return refused(problem)
    status = board.status_now(key)
    if not same_column(status, origin):
        return refused("moved_meanwhile", status)
    allowed = {"state": "allowed", "status": status, "nextStep": None, "checkedByTheSkill": False,
               "assignsToMe": rules["mover"] == "claim"}
    if rules["mover"] == "claim" or "dry_run" not in inspect.signature(board.provider.move_to).parameters:
        return allowed
    answer = board.provider.move_to(board.tasks, board.email(), board.secret("write_secret"), key, destination, dry_run=True)
    if reason_of(answer) or answer.get("needs_fields"):
        return refused("said_by_the_skill", answer.get("status") or status, reason_of(answer), answer.get("needs_fields") or [])
    return {**allowed, "nextStep": text_or_none(answer.get("next_step")), "checkedByTheSkill": True}


def move(board, known, key, origin, destination):
    rules = board.rules(known)
    problem = destination_problem(rules, origin, destination)
    if problem:
        return refused(problem)
    status = board.status_now(key)
    if not same_column(status, origin):
        return refused("moved_meanwhile", status)
    token = board.secret("write_secret")
    if rules["mover"] == "claim":
        answer = board.provider.claim(board.tasks, board.email(), token, key, board.claim_path())
    else:
        answer = board.provider.move_to(board.tasks, board.email(), token, key, destination)
    try:
        now = board.status_now(key)
    except Exception:
        now = None
    steps = [str(step) for step in answer.get("moved") or []]
    if now is not None and same_column(now, destination):
        return {"state": "moved", "status": now, "steps": steps}
    if not steps and now is not None and same_column(now, origin):
        return refused("said_by_the_skill", now, reason_of(answer), answer.get("needs_fields") or [])
    return {"state": "stopped", "status": now, "steps": steps, "reason": reason_of(answer),
            "needsFields": answer.get("needs_fields") or []}


def reference(key, title=None, status=None, url=None):
    return {"key": key, "title": text_or_none(title), "status": text_or_none(status), "url": text_or_none(url)}


def parent_of(card):
    key = text_or_none(card.get("parent") or card.get("epic_key") or card.get("subtask_of"))
    return reference(key, card.get("epic"), card.get("epic_status")) if key else None


def children_of(card):
    return [reference(child["key"], child.get("title"), child.get("status"), child.get("url"))
            for child in card.get("children") or [] if isinstance(child, dict) and child.get("key")]


def card_shown(card):
    return {
        "key": str(card["key"]),
        "title": card.get("title") or "",
        "status": card.get("status") or "",
        "url": text_or_none(card.get("url")),
        "owner": text_or_none(card.get("owner")),
        "type": text_or_none(card.get("type")),
        "description": text_or_none(card.get("description")),
        "parent": parent_of(card),
        "children": children_of(card),
    }


def registered(board, key):
    try:
        deliveries = load_module("crowd_control_deliveries", os.path.join(board.skill_directory, "deliveries.py"))
        entries = deliveries.read(board.cfg).get("deliveries") or []
    except Exception:
        return []
    return [
        {
            "review": str(entry["review"]),
            "stage": text_or_none(entry.get("stage")),
            "branch": text_or_none(entry.get("branch")),
            "hoursCard": text_or_none(entry.get("hours_card")),
            "hours": [
                {"at": text_or_none(logged.get("at")), "hours": logged["hours"],
                 "description": logged.get("description") or ""}
                for logged in entry.get("hours") or []
            ],
        }
        for entry in entries
        if key in (entry.get("card"), entry.get("hours_card"))
    ]


def hours_card(board, key, deliveries):
    tracking = board.config.source(board.cfg, "time_tracking")
    if not tracking:
        return None
    declared = next((entry["hoursCard"] for entry in deliveries if entry["hoursCard"]), None)
    if declared:
        return declared
    return key if board.tasks and tracking["provider"] == board.tasks["provider"] else None


def read_item(board, key):
    card, problem = None, None
    if not board.tasks or not board.can("card"):
        problem = NOT_READ
    else:
        try:
            card = card_shown(board.read_card(key))
        except Exception as error:
            problem = said_by(error)
    deliveries = registered(board, key)
    return {"card": card, "problem": problem, "deliveries": deliveries,
            "hoursCard": hours_card(board, key, deliveries)}


def logged_hours(board, log_time_directory, key):
    card = hours_card(board, key, registered(board, key))
    if card is None:
        return {"available": False, "card": None, "entries": [], "totalHours": 0, "canDelete": False}
    script = os.path.join(log_time_directory, "log_time.py")
    log_time = load_module("crowd_control_log_time", script)
    said = io.StringIO()
    sys.argv = [script, "entries", "--card", card]
    with contextlib.redirect_stdout(said), contextlib.suppress(SystemExit):
        log_time.main()
    told = json.loads(said.getvalue())
    if "error" in told:
        return {"failed": told["error"]}
    time_entry = load_module("crowd_control_time_entry", os.path.join(HERE, "time_entry.py"))
    return {
        "available": True,
        "card": card,
        "entries": [time_entry.entry_shown(entry) for entry in told.get("entries") or []],
        "totalHours": told.get("total_hours") or 0,
        "canDelete": time_entry.knows(log_time, script, "delete"),
    }


def said_by(error):
    if isinstance(error, urllib.error.HTTPError):
        return "HTTP %d — %s" % (error.code, error.reason)
    return "%s: %s" % (type(error).__name__, error)


def without_secrets(text):
    long_enough = [value for value in secrets_in_use if len(value) >= SHORTEST_SECRET]
    for value in sorted(long_enough, key=len, reverse=True):
        text = text.replace(value, HIDDEN).replace(json.dumps(value, ensure_ascii=False)[1:-1], HIDDEN)
    return text


def answer(arguments):
    skill_directory, action = arguments[0], arguments[1]
    board = Board(skill_directory)
    if action == "rules":
        return board.rules(json.loads(arguments[2]))
    if action == "item":
        return read_item(board, arguments[2])
    if action == "hours":
        return logged_hours(board, arguments[2], arguments[3])
    if action == "check":
        return check_move(board, json.loads(arguments[2]), *arguments[3:6])
    if action == "move":
        return move(board, json.loads(arguments[2]), *arguments[3:6])
    raise ValueError("unknown action: %s" % action)


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            result = answer(sys.argv[1:])
    except Exception as error:
        result = {"failed": said_by(error)}
    sys.stdout.write(without_secrets(json.dumps(result, ensure_ascii=False)))


if __name__ == "__main__":
    main()
