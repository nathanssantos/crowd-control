# ADR-0021 — The panel pauses, resumes and changes the mode of a stopped loop

- **Status:** accepted. Replaces the end of item 4 of ADR-0017
- **Date:** 25/11/2026

## Context

ADR-0017 left pausing, resuming and changing the mode as skill commands, in a session. In practice, they are three
small changes to a local file. Opening a session just for that spends tokens and time.

## Decision

1. **The three become buttons on the loop screen.** The `loop_ledger.py` bridge calls the skill's own functions:
   `pause`, `resume` and `set_mode`. The panel does not write the file on its own.
2. **The lock is the same as for the other changes.** With the loop running, by the recent heartbeat, the three are
   refused. A session is driving that record.
3. **Pausing asks for the question that waits for an answer.** It is what the skill records, and what the next person
   needs to read. The question stays on one line, with no vertical bar, because the record is a table.
4. **Resuming does not start an agent.** The record goes back to running, with the heartbeat of now. The dialog says
   so, and offers to go on to the request already written, which the person reads and sends.
5. **The modes come from the skill** (`MODE_LIMITS`), each with what it allows. A mode the skill does not know is
   refused in the skill's words.

## Consequences

- After resuming, the panel treats the loop as running until the heartbeat gets old (6 minutes). During that time it
  does not allow pausing again.
- A loop with an item in progress has a wait: the skill only lets another session take over after that same time
  without a heartbeat. The resume dialog warns about it.

## Rejected alternatives

- **Pausing a loop that is running.** The panel and the session would write the same file at the same time. For that
  case, the way is to ask the agent that drives it.
- **Resuming and sending the request right away.** Nothing starts an agent without the person reading and sending.
