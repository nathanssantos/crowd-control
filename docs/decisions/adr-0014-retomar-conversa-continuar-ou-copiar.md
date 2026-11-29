# ADR-0014 — Resuming an existing conversation: continue or copy

- **Status:** accepted
- **Does not apply in this repository since ADR-0029**
- **Date:** 25/11/2026

## Context

Whoever already uses Claude Code in the terminal has long conversations per repository, with days of context. The
panel needs to continue these conversations, like the terminal's `/resume`, instead of forcing a start from scratch.

The SDK lists the conversations of a folder and resumes any of them by identifier. It can also fork: open a new
conversation that starts with the old one's history.

A conversation is a history file. Two processes writing to it at the same time, the terminal and the panel, scramble
the history.

## Decision

1. **Each project has a conversation history in the panel,** read from the project's folder through the SDK's API.
2. **A conversation enters the panel in two ways,** and the person chooses:
   - **continue:** the panel follows the same conversation, with all the context. It needs to be closed in the
     terminal;
   - **copy:** the panel opens a fork. The original stays intact.
3. **The resumed conversation can become the project's agent.**
4. **The panel warns when the conversation seems open somewhere else.** The signal is the file having changed in the
   last two minutes. In that case the suggested option is copy.
5. **The panel imports only the recent messages** (the last 300), for the screen, and says how many were left out. The
   agent keeps the whole context, which belongs to Claude Code.
6. **Continuing the same conversation twice opens the same panel session.**

## Consequences

- The first use of the panel does not throw away what the person already built in the terminal.
- The person goes back and forth: what the panel does stays in the same conversation, which the terminal resumes later.
- The panel cannot prove that a conversation is closed in the terminal. The warning is by indication, and the decision
  is the person's.
- Importing the history of a very large conversation takes a few seconds (about 10 s for a 1.6 GB file, measured on
  25/11/2026).

## Rejected alternatives

- **Always copy.** It avoids the risk, but the person loses continuity with the terminal.
- **Always continue, without a warning.** It scrambles the conversation of whoever forgot the terminal open.
- **Reading the history file directly.** The format is not documented. The panel uses only the SDK's API.
- **Importing the whole conversation.** It weighs on the screen and does not change what the agent knows.
