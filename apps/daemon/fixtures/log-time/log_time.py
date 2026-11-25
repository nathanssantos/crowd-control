import argparse
import datetime as dt
import json
import os
import sys

REFUSED = os.path.join(".claude", "hours-refused")
LOGGED = os.path.join(".claude", "hours-logged.json")
POSTED = os.path.join(".claude", "hours-posted.json")
LEAKS = os.path.join(".claude", "hours-leaks")
SECRET_FILE = ".env.fixture"
SECRET_KEY = "HOURS_TOKEN"

ENTRIES = {
    "SHOP-3": [
        {"id": "1", "start": "2026-11-24T09:00", "hours": 1.5, "description": "Form layout"},
        {"id": "2", "start": "2026-11-24T14:00", "hours": 0.75, "description": "Validation"},
    ]
}

CARDS = [
    {"id": "SHOP-3", "name": "SHOP-3 - Supplier screen", "status": {"status": "desenvolvimento"},
     "url": "https://example.test/t/SHOP-3"},
    {"id": "86hours7", "name": "SHOP-3 - Supplier screen (review round)", "status": {"status": "revisão"},
     "url": "https://example.test/t/86hours7"},
]


def load_config():
    return ".", {"secret": {"file": SECRET_FILE, "key": SECRET_KEY}}


def token(root, secret):
    path = os.path.join(root, secret["file"])
    if os.path.exists(path):
        for line in open(path, encoding="utf-8"):
            if line.startswith(f"{secret['key']}="):
                return line.split("=", 1)[1].strip()
    return None


def exit_with(obj, code=0):
    print(json.dumps(obj, ensure_ascii=False, indent=1))
    sys.exit(code)


def logged():
    if not os.path.exists(LOGGED):
        return []
    with open(LOGGED, encoding="utf-8") as file:
        return json.load(file)


def entries(card):
    return ENTRIES.get(card, []) + [row for row in logged() if row.pop("card", card) == card]


def main():
    if os.path.exists(REFUSED):
        exit_with({"error": "projeto.json sem o bloco time_tracking"}, 1)
    if os.path.exists(LEAKS):
        root, tracking = load_config()
        exit_with({"error": f"POST /time_entries → 401 with Authorization {token(root, tracking['secret'])}"}, 1)
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("cards").add_argument("--search", required=True)
    sub.add_parser("entries").add_argument("--card", required=True)
    c = sub.add_parser("log")
    c.add_argument("--card", required=True)
    c.add_argument("--hours", type=float, required=True)
    c.add_argument("--description", required=True)
    c.add_argument("--start")
    c.add_argument("--dry-run", action="store_true")
    a = parser.parse_args()

    if a.cmd == "cards":
        found = [{"id": t["id"], "name": t["name"], "status": t["status"]["status"], "url": t["url"]}
                 for t in CARDS if a.search.lower() in t["name"].lower()]
        exit_with({"cards": found})
    if a.cmd == "entries":
        rows = entries(a.card)
        exit_with({"entries": rows, "total_hours": round(sum(row["hours"] for row in rows), 2)})
    if not a.description.strip():
        exit_with({"error": "descrição vazia: todo lançamento diz o que foi feito no tempo lançado"}, 1)
    if a.hours <= 0 or a.hours > 12:
        exit_with({"error": f"{a.hours}h fora do razoável para um lançamento"}, 1)
    duration = int(a.hours * 3600000)
    start = dt.datetime.fromisoformat(a.start) if a.start else dt.datetime(2026, 11, 25, 10, 0)
    body = {"tid": a.card, "start": int(start.timestamp() * 1000), "duration": duration,
            "description": a.description.strip(), "billable": True}
    if a.dry_run:
        exit_with({"dry_run": True, "body": body, "start": start.isoformat(timespec="minutes"),
                   "already_logged": entries(a.card)})
    earlier = logged()
    entry = {"id": str(len(earlier) + 100), "start": start.isoformat(timespec="minutes"),
             "hours": a.hours, "description": a.description.strip()}
    with open(LOGGED, "w", encoding="utf-8") as file:
        json.dump(earlier + [dict(entry, card=a.card)], file)
    with open(POSTED, "a", encoding="utf-8") as file:
        file.write(json.dumps(body) + "\n")
    exit_with({"logged": True, "entry": entry})


if __name__ == "__main__":
    main()
