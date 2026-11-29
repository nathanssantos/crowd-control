# Documentation

Read in this order the first time:

1. [`visao.md`](visao.md): the problem, what Crowd Control does and the principles.
2. [`arquitetura.md`](arquitetura.md): the three pieces and how they talk.
3. [`extensao.md`](extensao.md): the VS Code extension, the proof in a real VS Code and the session simulator.
4. [`skills-e-setup.md`](skills-e-setup.md): what Crowd Control reads from the skills and the setup through the screen.
5. [`fluxos.md`](fluxos.md): the graph of a loop.
6. [`conectores.md`](conectores.md): the sources of the pending items and the connector contract.
7. [`seguranca.md`](seguranca.md): threats and controls.
8. [`plano.md`](plano.md): the phases and what is left to decide.

For reference:

- [`acessibilidade.md`](acessibilidade.md): the audit of the screens, what was fixed and what was accepted.
- [`desenho.md`](desenho.md): the design choices of the screens.
- [`qualidade.md`](qualidade.md): the repository's gates.
- [`api.md`](api.md): the routes of the local service.
- [`pesquisa.md`](pesquisa.md): the survey, with the sources and the check date.
- [`decisions/`](decisions/): the recorded decisions.
  [ADR-0029](decisions/adr-0029-extensao-do-vscode.md) says what stays and which old decisions no longer apply here.
  Each of those carries the mark "Does not apply in this repository since ADR-0029". The terminal sessions are in
  [ADR-0022](decisions/adr-0022-observacao-por-hooks-de-comando.md).

## How to write here

- Portuguese, with short sentences and active voice.
- A fact about an outside tool carries a link and a date. What was not checked carries the mark **not confirmed**.
- A new decision, or an exception to a decision, becomes a file in `decisions/`, with the next number.
- A document describes the current state. What changed and why stays in the recorded decision.
- No person's name.
