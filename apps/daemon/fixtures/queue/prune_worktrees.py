import json
import subprocess
import sys

MERGED_PREFIX = "merged/"


def git(*args):
    return subprocess.run(["git", *args], capture_output=True, text=True, check=True).stdout


def worktrees():
    found = []
    for block in git("worktree", "list", "--porcelain").strip().split("\n\n"):
        fields = dict(line.partition(" ")[::2] for line in block.splitlines())
        found.append(
            {
                "path": fields["worktree"],
                "branch": fields.get("branch", "").removeprefix("refs/heads/") or None,
                "head": fields.get("HEAD"),
            }
        )
    return found[1:]


def decision(worktree):
    branch = worktree["branch"] or ""
    if branch.startswith(MERGED_PREFIX):
        return {**worktree, "action": "remove", "reason": f"entrega de {branch} já mergeada"}
    return {**worktree, "action": "keep", "reason": "nenhuma entrega mergeada com esta branch"}


apply = "--apply" in sys.argv
decisions = [decision(worktree) for worktree in worktrees()]
if apply:
    for entry in decisions:
        if entry["action"] == "remove":
            git("worktree", "remove", entry["path"])
            entry["backup"] = f"refs/backup/{entry['head'][:9]}"
json.dump({"applied": apply, "worktrees": decisions}, sys.stdout)
