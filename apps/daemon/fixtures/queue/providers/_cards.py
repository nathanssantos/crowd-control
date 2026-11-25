import json
import os

STATE = os.path.join(".claude", "board-state.json")
BROKEN = os.path.join(".claude", "board-broken")
CARDS = {
    "SHOP-1": {"title": "Supplier registry", "status": "development", "parent": None, "description": "The whole registry."},
    "SHOP-2": {"title": "Supplier API", "status": "development", "parent": "SHOP-1", "description": None},
    "SHOP-3": {
        "title": "Supplier screen",
        "status": "ready to start",
        "parent": "SHOP-1",
        "description": "Form with name and tax number.\n\n<b>No html is drawn.</b>",
    },
    "SHOP-7": {"title": "Supplier API tests", "status": "backlog", "parent": "SHOP-2", "description": None},
}


def statuses():
    if not os.path.exists(STATE):
        return {}
    with open(STATE, encoding="utf-8") as handle:
        return json.load(handle)


def put(key, status):
    known = statuses()
    known[key] = status
    with open(STATE, "w", encoding="utf-8") as handle:
        json.dump(known, handle)


def status(key):
    return statuses().get(key, CARDS[key]["status"])


def summary(key):
    return {
        "key": key,
        "title": CARDS[key]["title"],
        "status": status(key),
        "owner": None,
        "parent": CARDS[key]["parent"],
        "url": "https://example.test/t/%s" % key,
    }


def card(block, email, token, key):
    if os.path.exists(BROKEN):
        raise RuntimeError("the board refused the token %s" % token)
    if key not in CARDS:
        raise RuntimeError("card %s was not found" % key)
    shown = summary(key)
    shown["description"] = CARDS[key]["description"] or ""
    shown["children"] = [summary(child) for child in CARDS if CARDS[child]["parent"] == key]
    shown["comments"] = [{"who": "someone", "text": "a comment the panel does not show"}]
    return shown
