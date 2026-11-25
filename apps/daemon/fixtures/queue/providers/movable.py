import _cards

card = _cards.card


def status_of(block, email, write_token, key):
    return {"key": key, "status": _cards.status(key), "type": "Story"}


def move_to(block, email, write_token, key, destination, dry_run=False):
    current = _cards.status(key)
    result = {"key": key, "from": current, "destination": destination, "moved": []}
    if destination == "review" and not block.get("review_fields_filled"):
        return {**result, "status": current, "reached": False, "needs_fields": ["Test notes"],
                "stopped": 'para entrar em "review" faltam [\'Test notes\']: rascunho e aval antes de mover'}
    if dry_run:
        return {**result, "status": current, "reached": False, "next_step": "%s -> %s" % (current, destination)}
    stops_at = block.get("stops_at")
    reached = stops_at or destination
    _cards.put(key, reached)
    result["moved"].append("%s -> %s" % (current, reached))
    if stops_at:
        return {**result, "status": reached, "reached": False, "stopped": "sem transicao de %r" % stops_at}
    return {**result, "status": destination, "reached": True}
