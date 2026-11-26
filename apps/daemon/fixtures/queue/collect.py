import json
import os
import sys

FAILING_MARK = os.path.join(".claude", "collect-fails")
BROKEN_MARK = os.path.join(".claude", "collect-broken")
DESIGN_KEY = "DESIGN_API_KEY="
BOARD_STATE = os.path.join(".claude", "board-state.json")

SNAPSHOT = {
    "project": "shop",
    "code": {
        "shop": {
            "mine": [
                {
                    "number": 12,
                    "title": "feat: supplier form",
                    "branch": "feat/supplier-form",
                    "draft": True,
                    "pipeline": "success",
                    "url": "https://example.test/shop/pull/12",
                    "conflicts": False,
                    "merge_state": "clean",
                    "approved_by": [],
                    "delivery_tasks": ["SHOP-3"],
                    "cited_tasks": ["SHOP-1", "SHOP-3"],
                    "open_threads": [
                        {"id": 1, "file": "src/form.ts", "line": 10, "text": "Rename this", "replies": 0},
                        {"id": 2, "file": "src/form.ts", "line": 31, "text": "Missing test", "replies": 0},
                    ],
                }
            ],
            "marked_as_reviewer": [
                {
                    "number": 9,
                    "title": "fix: tax rounding",
                    "branch": "fix/tax-rounding",
                    "url": "https://example.test/shop/pull/9",
                }
            ],
        }
    },
    "tasks": {
        "list": "Shop board",
        "todo": [
            {
                "key": "SHOP-3",
                "title": "Supplier screen",
                "status": "ready to start",
                "parent": "SHOP-1",
                "has_description": True,
                "updated_on": "2026-11-20",
                "url": "https://example.test/t/SHOP-3",
            }
        ],
        "in_flight": [
            {
                "key": "SHOP-3",
                "title": "Supplier screen",
                "status": "ready to start",
                "parent": "SHOP-1",
                "has_description": True,
                "updated_on": "2026-11-20",
                "url": "https://example.test/t/SHOP-3",
                "on_board": True,
                "pending_subtasks": [],
            },
            {
                "key": "SHOP-2",
                "title": "Supplier API",
                "status": "development",
                "parent": "SHOP-1",
                "has_description": False,
                "updated_on": "2026-11-21",
                "url": "https://example.test/t/SHOP-2",
                "on_board": True,
                "pending_subtasks": ["SHOP-7"],
            },
        ],
        "rejected": [
            {
                "key": "SHOP-5",
                "title": "Tax field",
                "status": "rejected",
                "url": "https://example.test/t/SHOP-5",
            }
        ],
        "cards_to_move": [
            {
                "key": "SHOP-2",
                "title": "Supplier API",
                "current_status": "development",
                "should_be": "review",
                "why": "its review is open",
            }
        ],
        "board_coherence": {
            "actual_board_columns": ["backlog", "ready to start", "development", "review", "done"]
        },
    },
}


def design():
    if os.path.isfile(".env.local"):
        with open(".env.local", encoding="utf-8") as handle:
            if DESIGN_KEY in handle.read():
                return {"threads": []}
    return {"error": "sem credencial para o provedor de design"}


def with_board_state(tasks):
    if not os.path.exists(BOARD_STATE):
        return tasks
    with open(BOARD_STATE, encoding="utf-8") as handle:
        moved = json.load(handle)

    def now(card):
        return {**card, "status": moved.get(card["key"], card["status"])}

    return {**tasks, "todo": [now(card) for card in tasks["todo"]], "in_flight": [now(card) for card in tasks["in_flight"]]}


def main():
    if os.path.exists(BROKEN_MARK):
        sys.stdout.write("not json")
        return
    snapshot = dict(SNAPSHOT, tasks=with_board_state(SNAPSHOT["tasks"]))
    if os.path.exists(FAILING_MARK):
        snapshot["code"] = {"error": "HTTP 401 — Unauthorized"}
    if "time_tracking" in sys.argv:
        snapshot["time_tracking"] = {"not_configured": True}
    if "design" in sys.argv:
        snapshot["design"] = design()
    json.dump(snapshot, sys.stdout)


if __name__ == "__main__":
    main()
