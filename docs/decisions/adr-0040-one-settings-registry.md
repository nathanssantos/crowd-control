# ADR-0040: every assistant setting comes from one registry

## Context

The owner wants the assistant to change any of its own settings when he asks, starting with the voice, and wants a
new setting to be easy to add later. Until now only some settings were reachable, and what the gate needed (label,
free or not, narrowing) sat in one table while the store, the spoken line and the ranges lived in other places.

## Decision

1. **One entry per setting** in `packages/assistant-gate/src/settings.ts`. An entry says the kind (choice, number,
   switch, text, list, path, record), the labels in Portuguese and English, the gate class (free, checked or asks),
   the narrowing that is free, when the change takes effect, where it is stored (settings, the identity file when it
   declares the key, or the personality file) and how its value is spoken.
2. **Everything derives from it:** the validation and classification of `setting_change`, the summary and the spoken
   line of a held change, the answer of `setting_change` (previous value, when it takes effect, the new answer
   language) and the `settings_list` tool. Ranges and options come from the protocol schema, never repeated.
3. **No setting is out of reach.** The class decides how it goes out: free runs; checked goes to the checker in
   automatic mode and asks in manual mode; asks waits for the person's yes in both modes. "What is sensitive asks for
   authorization, even in automatic mode, only that."
4. **A restart never cuts the turn that asked for it.** The session restarts only when no turn is open, and resumes
   the same conversation.

## Consequences

- A new setting is its schema in `packages/protocol/src/assistant.ts` plus one entry. A test fails while a key of the
  schema has no entry, and the type does not compile.
- The model and the effort moved from "always asks" to checked: in automatic mode, the checker compares the change
  with what the person said.
- `home` takes effect only at the next start of the service; the list says so instead of restarting the service.
- A change of the allowed connectors or MCP servers now restarts the session after the turn, so it takes effect.
