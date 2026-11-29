# Flows

A loop shows on the screen as a flow: boxes and arrows that show what is done, what runs now, what can start, and what
waits on another item. The model is generic ([ADR-0009](decisions/adr-0009-generic-flow-from-several-sources.md)).
Today the only flow source is the loop's record.

The flow is a read-only view. It orchestrates nothing. The loop skill drives the loop, in the terminal.

## What the person sees

- **What runs now** and **what can start**, highlighted.
- **The lanes** (docs, back, front), side by side.
- **The dependencies**, as arrows. A dependency on an item that does not exist shows on the blocked item, with the reason.
- **The open questions**, above the graph. The blocking one is marked.
- **The mode and the agent limit**, at the top.

Clicking an item opens its detail: the state, the lane, what it depends on and, when the loop is stopped, the buttons to
mark it as done, discard it or reopen it.

The same flow has two presentations, made from the same data:

| Presentation | What for |
|---|---|
| **Graph** | Boxes and arrows, with lanes. Shows parallelism and dependency at a glance |
| **List** | The same information as a list. Serves screen readers, narrow screens and whoever prefers to read |

On a narrow screen, only the list shows.

## The model

The contract is in `packages/protocol`. A flow is a graph of nodes and arrows:

| Concept | How it comes out of the model |
|---|---|
| Node | A loop item, with label, state, lane and the item's number |
| State | `pending`, `ready`, `running`, `waiting`, `queued`, `done`, `failed`, `blocked` or `skipped` |
| Arrow | `needs`, when one item waits on another; `then`, when one comes after the other |
| What comes next | The nodes in `ready`: pending, with every dependency done |
| Certainty | `confirmed`, when the record says so; `assumed`, when it was inferred. The assumed one shows with a dotted line |

`loopFlow`, from `packages/core`, builds the flow from the record. `layoutFlow` computes the position of the boxes.

## Where a loop's flow comes from

The loop's record lives in the project, in `.claude/loops/<escopo>.md`. The service reads it through the skill bridge,
with the skill's own code ([ADR-0017](decisions/adr-0017-loop-read-by-the-bridge.md)). The routes are in [`api.md`](api.md).

**The skill decides what comes next, not the screen.** Choosing the next item depends on the mode and the per-lane limit.
That rule is already in the loop script. The screen only shows what the script answers.

Pausing with a question, resuming, changing the mode and finishing call the same script
([ADR-0021](decisions/adr-0021-pause-resume-and-change-the-mode-from-the-screen.md)). Resuming does not start an agent: a
terminal session still drives the loop.

A loop paused with a question and a loop that finished become pending items of the project. They show in the extension's
"Precisa de você" ("Needs you") list.

## What changes in the skills repository

1. `ledger.py <escopo> flow --json`: items, lanes, dependencies, states, questions and what can start now. Today the
   bridge builds this from the loop state.

This change does not alter what the skill does in the terminal.
