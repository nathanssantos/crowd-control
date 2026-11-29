# ADR-0017 — The loop is read by a bridge, with the skill's own code

- **Status:** accepted, provisional
- **Date:** 25/11/2026

## Context

The loop is the flow that matters most to show. Its record already has everything: items, lane, dependencies, state,
mode and questions. But the loop's script only answers in text for people. JSON output is an improvement requested in
the skills repository (`docs/skills-and-setup.md`), and it does not exist yet.

The rule of ADR-0005 forbids the panel from reimplementing what a skill's script does. Reading the record file on its
own would break this rule at two points: the table format and the decision of what can start now, which depends on
the mode and on the limit per lane.

## Decision

1. **A small bridge, in Python, inside the service** (`apps/daemon/bridge/loop_ledger.py`). It loads the installed
   skill's `ledger.py` and calls its functions: read the record, list the items, say what can start, what is blocked
   and what the mode is. The bridge only converts the answer into JSON.
2. **The skill used is the same one Claude Code uses:** the personal copy, if it exists, otherwise the project's.
3. **No loop rule lives in the panel.** What can start now comes from `ready_items`, from the skill.
4. **The bridge reads, and writes only what the person clicked.** Marking an item as done, reopening or discarding an
   item uses the skill's `mark` command. Marking the whole loop as done writes `status: DONE` and the end time with
   the skill's own write functions; reopening writes `PAUSED`. The panel never edits the file on its own. Pausing with
   a question, resuming and changing the mode moved to the screen, with the same lock, in
   [ADR-0021](adr-0021-pause-resume-and-change-the-mode-from-the-screen.md).
5. **A loop that is running is not changed from the screen.** If the last heartbeat is recent, by the limit the skill
   declares, the panel refuses the change: there is a session driving that record.
6. **The service reads again only when a record changes.** The list is kept by the name, date and size of each file.
7. **When the skill gets JSON output, the bridge goes away.** The contract (`loopLedgerSchema`) stays the same.

The only reading the bridge does on its own is the questions table, which the skill does not expose as a function.

## A loop's state, as the screen shows it

The record's `status` field is not enough: a loop abandoned without closing keeps saying `RUNNING` for weeks. The rule,
in a single function (`loopStatus`, in `packages/core`), used by the list, the loop screen and the watcher:

| In the record | On the screen |
|---|---|
| `RUNNING` with a heartbeat within the skill's limit (6 minutes) | "Rodando" ("Running") |
| `RUNNING` without a recent heartbeat | "Parado" ("Stopped"), with the date of the last heartbeat |
| `PAUSED` touched in the last 14 days | "Pausado, espera você" ("Paused, waiting for you") |
| `PAUSED` older | "Pausado" ("Paused"), with the date |
| `DONE`, with or without text after it | "Concluído" ("Done") |
| `PLANEJADO` or `PLANNED` | "Planejado" ("Planned") |
| Without the field | "Sem estado" ("No state") |
| Any other text | The text, with only the first letter capitalized |

## Consequences

- The loop's graph works today, without changing the skills repository.
- The bridge depends on the names of twelve functions and two constants of `ledger.py`. If the skill renames one, the bridge fails with a clear error, and the
  screen shows "a skill do loop não respondeu como esperado" ("the loop skill did not answer as expected"). It never
  shows wrong data in silence.
- The service now needs `python3`, which the skill itself already requires.
- Measured on the reference project: 47 loops listed in 0.15 s.

## Rejected alternatives

- **Reading the record file in the service.** It duplicates the format and the rule of what can start.
- **Waiting for the skill's JSON output.** It leaves the most requested flow without a screen, for a change that
  depends on another repository.
- **Reading the script's text output.** The text is for people and changes without warning.
