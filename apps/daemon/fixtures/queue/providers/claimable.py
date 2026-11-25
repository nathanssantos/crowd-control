import difflib

import _cards

card = _cards.card


def resolve_status(name, actual):
    close = difflib.get_close_matches(name, actual, n=1, cutoff=0.8)
    return close[0] if close else name


def claim(block, email, token, key, path):
    print("claiming %s" % key)
    if block.get("owned_by"):
        return {"key": key, "claimed": False, "code": "owned_by_someone_else",
                "reason": "o card ja esta com %s" % block["owned_by"]}
    current = _cards.status(key)
    _cards.put(key, path[-1])
    return {"key": key, "claimed": True, "status": path[-1], "moved": ["%s -> %s" % (current, path[-1])]}
