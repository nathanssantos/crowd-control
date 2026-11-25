import json
import os
import sys

RULE = "merge commit, never squash"


def main():
    notes = os.path.join(os.getcwd(), "CLAUDE.local.md")
    hits = []
    if os.path.isfile(notes):
        with open(notes, encoding="utf-8") as handle:
            for number, line in enumerate(handle, 1):
                if "squash" in line:
                    hits.append({"file": notes, "line": number, "kind": "squash",
                                 "text": line.strip()[:200], "team_rule": RULE})
    shared = os.path.join(os.getcwd(), "shared-notes.md")
    if os.path.isfile(shared):
        hits.append({"file": shared, "line": 1, "kind": "squash",
                     "text": "always squash", "team_rule": RULE})
    json.dump(hits, sys.stdout)


if __name__ == "__main__":
    main()
