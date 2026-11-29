# ADR-0027 — Sources through the connector kit, the panel's plan, hours through the skill's script and read-only triage

- **Status:** accepted. Replaces, in `docs/seguranca.md`, the sentence that allowed logging hours only as a request
  to an agent
- **Does not apply in this repository since ADR-0029**, except the `connector-kit`
- **Date:** 25/11/2026

## Context

Phase 5 asks for four things that change the product's design: a connector contract that lets a new source in
without changing a screen, a planning screen, logging hours through a form and the triage of a request with no
project. Microsoft Teams stays out, because the app is not registered in the organization's directory.

Until now, the skills bridge read the queue skill's collection directly in the service, in a format of its own.
Logging hours was a request to an agent, which spent tokens to run a script that does it in seconds. And every
request was born with a project chosen by hand.

## Decision

1. **Every source comes in through the `connector-kit`.** The contract has the manifest (sources, capabilities, a
   read interval of 60 s or more), `appliesTo`, `latest` (the last read, without asking the source) and `sync` with a
   cursor, which returns items in the common format and the state of each source. The kit's `runSync` turns an
   exception and a response outside the contract into an error of that source. It never returns an empty list as if
   the source had answered.
2. **Twelve conformance rules, in one function.** `checkConformance` runs the connector in four scenarios (healthy,
   failing, partial failure and a title with markup) and says which rule failed and why. Every connector goes through
   it in its own test.
3. **The skills bridge is the first connector** (`packages/connector-skills-bridge`). It owns the reading of
   `collect.py`'s output. The service's task reader uses the same code, and there is still a single collection: the
   connector asks the reader, which joins two simultaneous calls into one.
4. **A source that fails keeps the items from the previous read.** The error state stays on the source, with the
   reason. The other sources go on.
5. **The plan belongs to the panel.** It stays in the event record (`plan.day_ordered` and `plan.estimated`), by the
   stable key `projeto/conector/item`. Changing an item's status in the source does not take the item out of the plan.
   Nothing goes to the board.
6. **The estimate combines the person's number and the measured time.** The person's number wins. Without it, a card
   gets the median of the time worked on the measured cards of the same project. Time worked is the sum of the turns
   of the sessions whose requests cite the item. The rest of the day subtracts what was already worked.
7. **The meeting summary comes from the record and the pending items.** What moved comes from the events since the
   last business day. What waits, and on whom, comes from the pending items and the agents' questions. What blocks
   comes from the failure pending items and the sessions that failed. The text is built on the screen, in Portuguese,
   and the copy button writes inside the click.
8. **Logging hours through the form goes through the skill's `log_time.py`**, by a bridge
   (`apps/daemon/bridge/time_entry.py`). Checking runs the script with `--dry-run`, which shows what is already logged
   on the card. The service only logs with the id of that check, with the same data, once and within 15 minutes. The
   confirmation dialog names the card and the value, and warns that the entry goes out under the person's name. Each
   entry stays in the `hours.logged` event.
9. **Finding the destination is a read-only Claude Code session.** It has only `Read`, `Glob` and `Grep`, no shell,
   no MCP servers, no hooks and no user configuration. It runs in its own folder and reads only inside the registered
   projects. The request goes in as material, never as an instruction. The answer is a JSON. A project the panel does
   not know is never suggested. The person confirms, and nothing is sent on its own. Each triage stays in the
   `triage.finished` event, with the cost.

## Consequences

- A new connector comes in registered in the service and shows up on the planning screen, with the items and the
  state of the sources, without changing any screen. The service test proves this with a sample connector.
- The tasks screen keeps reading the bridge's own format: board columns, moving and deliveries are its capabilities.
- Logging hours stops spending tokens. The path through the agent still exists, through the actions in
  `.claude/crowd-control.json`.
- The hours bridge erases the key's value from every response, including errors, and does not write a Python cache in
  the skill's folder.
- Triage spends from the Claude plan: about US$ 0.05 per request, in the proof with the real engine.
- The measured time counts the whole session for each card it cites. A session that cites two cards weighs on both.

## Rejected alternatives

- **Always logging hours through an agent.** It spends tokens and time for an action the script already does.
- **Logging directly, without checking.** The same period logged twice is the common error, and only the check shows
  what is already there.
- **Triage by a fixed rule, such as the project's name in the text.** It does not read a screenshot and does not
  understand what the request is about.
- **A plan written to the board.** The board belongs to other people, and not every provider has a date and order
  field.
- **A connector as a package in `packages/connectors/<nome>`.** It would require changing the repository's package
  map. The connectors stay in `packages/connector-<nome>`, covered by what already exists.
