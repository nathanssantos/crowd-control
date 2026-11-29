# The memory of whoever changes the assistant (SIM)

The assistant behaves by what is in a handful of files: the fixed rules, the persona, the rules of the checker and of
the judge, the description of the tools, the class of each one and what counts as speech. Changing them is changing
the assistant's harness. This page says how to record each change, so no one repeats what already failed.

The technique comes from the paper "Self-Improvement Memory" (arXiv 2611.18856). It is a memory for whoever edits the
harness, never for the agent that does the tasks.

## The file and the record

`docs/assistente/sim.json`, a single file. Each record is a card of six short lines:

```
rootCause   Long silence while tools run before the first sentence (B: 32 s)
rationale   Do what was asked; do not announce; speak on a result
predicted   narration in 0/20 answers
observed    C: 19/20 no narration, 1 narrated a step; proof: 1 narration
model       claude-sonnet-5-5
domain      conversation
```

- **`rootCause`:** the supposed cause. Written only once: the records that attack the same cause stay together under
  it.
- **`rationale`:** the change, stated as the rule it brings.
- **`predicted`:** what is expected, written **before** measuring. With a number whenever there is a count.
- **`observed`:** what was measured, in one line, with the place in one word ("C: …", "proof: …", "corpus: …"). When
  part worked and part did not, the same line says both. It stays `null` while nothing was measured. A place still to
  be measured is written as `untested` ("conversation untested").
- **`model` and `domain`:** from a closed list at the top of the file, no sentence.
- **Besides the card, only what the gate needs:** `id`, `files` (the files the change touched), `commit` and `kept`
  (`true`, `false` or the id of the record that replaced it).
- A decision of the person that goes against an obvious fix is a record of its own, with the decision in the
  `rationale`, no files and `kept: true`.

**At the top of the file, said once:** `sessions` (sessions A, B, C and the name of the log of each one), `models`,
`domains`, `paths` (the shorthand for paths: `brain:prompt.ts` is `packages/assistant-brain/src/prompt.ts`), the list
of watched files (`harness`) and the stamp of each one (`covered`).

**The limits, which `pnpm sim:check` checks:** the cause with up to 80 characters; `rationale`, `predicted` and
`observed` with up to 90 each. A record cites the session by its letter, never by the path of the log. The error
message says the record, the field and how much it went over.

The text of the file is in English, like the code. No person's name.

## The rule

1. Before editing a watched file, read the whole `sim.json`.
2. Say which cause the change attacks. If none fits, open a new one.
3. Write the `predicted` **before** measuring.
4. Run `pnpm sim:stamp <registro>`. It writes the stamp of the content of that record's watched files.
5. After measuring (a real session, a proof, a corpus), write the `observed`.
6. Never delete a record. An undone change gets a new record that says so, and the old one gets the id of the new one
   in `kept`.
7. After switching models, reassess the kept records instead of trusting them.

`pnpm sim:pending` lists the records without `observed` and the ones that still say `untested`.

## The gate

`pnpm sim:check` runs inside `pnpm gate`. It fails when:

- the file does not pass the schema (the message says the field);
- an id repeats, or a reference points to something that does not exist;
- a line goes over the limit, or the `model` and the `domain` are not in the list at the top;
- a watched file does not exist;
- a watched file changed and no record wrote its current content. The message says what to do.

A convention kept only by discipline has no gate. This is the gate.

## The assistant does not read it

The assistant's own file tools refuse `sim.json`: both reading it and searching its content. It cannot adjust what it
does by what was measured about it.

## The cleanup at the checkpoint

The memory is read whole before every change, so growing has a cost. That is why it is cleaned from time to time.

- **When:** at a checkpoint, when the assistant is working well in a real conversation. Never in the middle of a round
  of fixes, and never with a record still waiting to be measured.
- **Who decides:** the person. They choose between starting from scratch and curating what is there.
- **Curating is keeping what still teaches:**
  - the record that failed and why, when the error can come back. It is what stops someone from trying again;
  - the change in force today, with what was measured;
  - a decision of the person that goes against what would look like an obvious fix.
- **And removing what no longer teaches:** intermediate records already replaced, problems solved by something that
  left the product, and repeated measurements.
- **How:** the old version stays in the git history, with the commit cited at the top of the new file. After the
  cleanup, `pnpm sim:stamp` and `pnpm sim:check`.

During the work the rule above still holds: nothing is deleted. The cleanup is a separate act, decided, and not a way
to make a record that went wrong disappear.

## What does not go here

`sim.json` watches the assistant's harness. Decisions about how the fronts work (for example, how much each front
tests, in the root `CLAUDE.md`) do not go into it. They live in `CLAUDE.md`. For whoever changes the harness, the same
holds: during the work, run the test of what changed and one `pnpm sim:check`; whoever integrates runs the whole gate.
