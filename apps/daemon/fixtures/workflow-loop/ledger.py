import re

LIVE_TICK_SECONDS = 6 * 60

MODE_LIMITS = {
    "balanced": {"dev_total": 5, "dev_per_lane": 1, "reviewers": 5},
    "performance": {"dev_total": None, "dev_per_lane": None, "reviewers": None},
}


def read(scope):
    with open(".claude/loops/%s.md" % scope, encoding="utf-8") as handle:
        return handle.read()


def field(text, name):
    found = re.search(r"^%s:[ \t]*(.*)$" % re.escape(name), text, re.M)
    return (found.group(1).strip() or None) if found else None


def mode_of(text):
    return field(text, "mode") or "balanced"


def split_cells(line):
    return [cell.strip() for cell in line.strip().strip("|").split("|")]


def items(text):
    rows = []
    for line in re.findall(r"^\|\s*\d+\s*\|.*$", text, re.M):
        cells = split_cells(line)
        rows.append({
            "n": cells[0],
            "item": cells[1],
            "state": cells[2],
            "lane": cells[3],
            "deps": [token for token in cells[4].split(",") if token.strip().isdigit()],
            "bad_deps": [],
        })
    return rows


def ready_items(rows, mode):
    done = {row["n"] for row in rows if row["state"] == "done"}
    return [row for row in rows if row["state"] == "open" and all(dep in done for dep in row["deps"])]


def stuck_items(rows):
    known = {row["n"] for row in rows}
    return {
        row["n"]: ["depende do item %s, que não existe" % dep for dep in row["deps"] if dep not in known]
        for row in rows
        if any(dep not in known for dep in row["deps"])
    }


def unreadable_lines(text):
    return []


def write(scope, text):
    with open(".claude/loops/%s.md" % scope, "w", encoding="utf-8") as handle:
        handle.write(text)


def now():
    return "2026-11-25T12:00:00Z"


def set_field(text, name, value):
    changed, count = re.subn(r"^%s:([ \t]*).*$" % re.escape(name), lambda m: "%s:%s%s" % (name, m.group(1) or " ", value), text, count=1, flags=re.M)
    return changed if count else text


def mark(scope, number, new_state, commit=""):
    if new_state not in ("open", "in progress", "done", "dropped"):
        raise SystemExit("estado inválido: %r" % new_state)
    text = read(scope)
    lines = text.splitlines()
    for index, line in enumerate(lines):
        cells = split_cells(line) if line.startswith("|") else []
        if cells and cells[0] == str(number):
            cells[2] = new_state
            lines[index] = "| " + " | ".join(cells) + " |"
            write(scope, "\n".join(lines) + "\n")
            print("item %s -> %s" % (number, new_state))
            return
    raise SystemExit("item %s não encontrado no ledger" % number)
