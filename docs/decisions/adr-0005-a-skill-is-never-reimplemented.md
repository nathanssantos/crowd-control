# ADR-0005 — A skill is never reimplemented

- **Status:** accepted
- **Date:** 25/11/2026

## Context

The projects already have a work cycle written in skills, with scripts that talk to the board, the code hosting and
the time tracking. A panel that redid this logic would create two versions of each rule, and they would diverge at the
first change.

## Decision

Crowd Control uses a skill in three ways, and in no other:

1. **Action:** starts a Claude Code session with the skill.
2. **Data:** calls the skill's script and reads its JSON output.
3. **Catalog:** lists the skills by their header and by what the session reports.

The panel's buttons are declared in an optional project file, `.claude/crowd-control.json`. It describes where the
button appears and what arguments it passes. It does not describe behavior.

When a piece of JSON data is missing, the fix goes into the skill's script, in the skills repository.

## Consequences

- The skill changed, the panel changed, without touching the panel's code.
- Whoever uses only the terminal loses nothing.
- The panel depends on the format of the JSON outputs. That is why they get a version field.
- A screen that needs new data waits for a change in another repository.

## Rejected alternatives

- **Our own connectors from day one, ignoring the scripts.** It duplicates the status, card and hours rule that the
  team's adapter already resolves.
- **Moving the skills' logic into the panel.** It breaks whoever uses the terminal and ties the team to the panel.
