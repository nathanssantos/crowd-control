# ADR-0009 — Generic flow: one model, several sources

- **Status:** accepted. The signals are confirmed in phase 0
- **Date:** 25/11/2026

## Context

The panel needs to show which step a piece of work is at, which comes next and which run in parallel. This applies to
the loop, which is the main case, and to any skill or flow with more than one step, including those that do not exist
yet.

Skills are text for an agent to follow. They do not emit "step 3 of 9". What Claude Code emits are facts: a skill was
called, a subagent started, a command ran, a task on the agent's list changed state. Some skills, like the loop,
already keep their own state in a file.

## Decision

1. **A single model:** a graph with levels. Nodes with state, order and dependency arrows, lanes and nodes inside
   nodes. The model knows no skill.
2. **Four sources, which add up:**
   - the structure observed in the session, which asks for nothing;
   - the agent's task list, which asks for nothing;
   - the flow declared by the skill, in a `flow.json` next to it;
   - the state written by the skill, read from a script in JSON.
3. **Natural signal before marker.** The panel finds the current step by what the skill already does there. The
   explicit marker is for the step with no action of its own.
4. **Confirmed or assumed.** Every node says how the panel knows its state. A step without a signal never appears as
   done.
5. **The flow is read-only.** Whoever decides the next step is the skill. In the loop, the list of what can start comes
   from the loop's script, not from a panel rule.
6. **Two presentations of the same data:** the graph and the list of steps.

The `flow.json` lives in the skills repository, next to the skill it describes. A test checks each step against the
headings of `SKILL.md`.

## Consequences

- Any session has a flow, even without declaring anything. It improves as the skill declares more.
- The loop, the build, the review and the delivery use the same design. The setup assistant too.
- The panel does not get one screen per skill. A new skill does not change the panel's code.
- A session open in the terminal also has a flow, because the observation hooks bring the same facts.
- The end of a skill that runs in the main conversation is always assumed, because Claude Code does not signal that
  end.
- There is one more file to maintain per skill. The headings test holds back the drift.
- The agent's task list depends on tools that are not turned on in every model. The panel turns them on in the
  sessions it manages.

## What is built (25/11/2026)

- The flow model is in `packages/protocol` (`flow.ts`).
- A session's flow comes from the conversation, in `packages/core` (`sessionFlow`). It joins the two sources that ask
  for nothing: skills called, subagents and the task list. There is no new event: the flow is a projection.
- Subagents that ran together form a wave. The next wave receives the arrows from the previous one. This is how a
  review appears with the reviewers in parallel and the consolidator after them.
- A loop's flow comes from the loop's record (`loopFlow`), read by the bridge of ADR-0017.
- **The drawing always shows the current plan.** In the session, each change to the task list arrives as an event and
  the flow is rebuilt: a step that is new, renamed, completed, deleted or with a new dependency. When the agent reads
  its own list, the panel replaces its list with the engine's, which is the official one. This also fixes the list of a
  conversation resumed from history. In the loop, the screen rereads the record every few seconds, and the service
  always reads the file as it is.
- The panel asks the agent, in the session's instructions, to change the list as soon as the plan changes.
- **The position of the boxes is calculated in `packages/core`** (`layoutFlow`): the column is the depth of the
  dependency, and each lane is a band. The calculation is a pure function, with a test. React Flow only draws. elkjs
  stays out while this calculation is enough: it weighs more than 1 MB and is not deterministic enough for a simple
  test.

## Rejected alternatives

- **A hand-made screen for each skill.** It looks good for the loop and does not serve the rest. Each new skill would
  ask for code in the panel.
- **Requiring every skill to announce each step.** It puts a new instruction in every skill, and the drawing starts to
  depend on the agent remembering to announce.
- **Taking the steps from the headings of `SKILL.md`, without a declaration.** The headings are text for the agent. Not
  every heading is a step, and the order of the text is not always the order of execution. The headings stay only as
  the test's anchor.
- **The panel calculating the loop's next item.** It would duplicate the mode and lane rule that the loop's script
  already has.
- **Only the graph, without the list.** A graph alone does not serve a screen reader or a small screen.
