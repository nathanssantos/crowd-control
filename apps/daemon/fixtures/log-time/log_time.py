import json
import os
import sys

REFUSED = os.path.join(".claude", "hours-refused")

ENTRIES = {
    "SHOP-3": [
        {"id": "1", "start": "2026-11-24T09:00", "hours": 1.5, "description": "Form layout"},
        {"id": "2", "start": "2026-11-24T14:00", "hours": 0.75, "description": "Validation"},
    ]
}


def main():
    if os.path.exists(REFUSED):
        json.dump({"error": "projeto.json sem o bloco time_tracking"}, sys.stdout)
        sys.exit(1)
    card = sys.argv[sys.argv.index("--card") + 1]
    rows = ENTRIES.get(card, [])
    json.dump({"entries": rows, "total_hours": round(sum(row["hours"] for row in rows), 2)}, sys.stdout)


if __name__ == "__main__":
    main()
