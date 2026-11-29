# Documentation

Read in this order the first time:

1. [`vision.md`](vision.md): the problem, what Crowd Control does and the principles.
2. [`architecture.md`](architecture.md): the three pieces and how they talk.
3. [`extension.md`](extension.md): the VS Code extension, the proof in a real VS Code and the session simulator.
4. [`skills-and-setup.md`](skills-and-setup.md): what Crowd Control reads from the skills and the setup through the screen.
5. [`flows.md`](flows.md): the graph of a loop.
6. [`connectors.md`](connectors.md): the sources of the pending items and the connector contract.
7. [`security.md`](security.md): threats and controls.
8. [`plan.md`](plan.md): the phases and what is left to decide.

For reference:

- [`accessibility.md`](accessibility.md): the audit of the screens, what was fixed and what was accepted.
- [`design.md`](design.md): the design choices of the screens.
- [`quality.md`](quality.md): the repository's gates.
- [`static-analysis.md`](static-analysis.md): the analysers, how a finding is accepted, and the tools left out.
- [`api.md`](api.md): the routes of the local service.
- [`research.md`](research.md): the survey, with the sources and the check date.
- [`decisions/`](decisions/): the recorded decisions.
  [ADR-0029](decisions/adr-0029-vscode-extension.md) says what stays and which old decisions no longer apply here.
  Each of those carries the mark "Does not apply in this repository since ADR-0029". The terminal sessions are in
  [ADR-0022](decisions/adr-0022-observation-through-command-hooks.md).

## How to write here

- English, with short sentences and active voice. Portuguese is only for messages to people and for the product's
  own screen text and speech, which are quoted as they are.
- A fact about an outside tool carries a link and a date. What was not checked carries the mark **not confirmed**.
- A new decision, or an exception to a decision, becomes a file in `decisions/`, with the next number.
- A document describes the current state. What changed and why stays in the recorded decision.
- No person's name.
