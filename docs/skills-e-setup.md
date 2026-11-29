# Skills and configuration

Crowd Control works with the skill structure the projects already have. It does not copy the logic of any skill and
does not create a second place for configuration ([ADR-0005](decisions/adr-0005-skill-nunca-se-reimplementa.md)). This
document says what it reads and how the setup becomes a screen.

## What the projects already have

| Piece | Where it lives | What it is |
|---|---|---|
| Skills | `<repo>/skills`, linked at `<repo>/.claude/skills`; personal copy in `~/.claude/skills` | The work cycle: survey, build, review, deliver, publish |
| Team adapter | `<repo>/.claude/projeto.json` (versioned) | Code hosting, board, hours, gates, reviewers, deploy. No secret inside |
| Machine configuration | `<repo>/.claude/projeto.local.json` (not versioned) | Identity, machine paths, overrides |
| Keys | The project's environment file (`.env.local`, by default) | Source tokens and test accounts |
| Loop record | `<repo>/.claude/loops/<escopo>.md` | Items, mode, state and questions of each loop |

When both copies of a skill exist, Claude Code loads the personal one.

The scripts that answer in JSON are Crowd Control's data door:

| Script | What it returns |
|---|---|
| `setup-project/doctor.py --json` | What is missing on the machine: tools, keys, the fix for each item |
| `setup-project/conflicts.py --json` | Lines of the personal notes that contradict the team process |
| `queue/collect.py [fonte...]` | Reviews, cards and design comments, by source |
| `workflow-loop/ledger.py <escopo> state` | A loop's state: items with lane and dependencies, mode, verdict, questions |

## What is wired

| What shows | Where it comes from | Route |
|---|---|---|
| The source pending items | `queue/collect.py tasks code`, through the bridge (`docs/conectores.md`) | `POST …/pendings/check` |
| The loops and the graph of each one | The loop's `ledger.py`, through the ADR-0017 bridge | `GET …/loops` |
| Pause, resume, change mode and finish a loop | `pause`, `resume`, `set_mode` and the `ledger.py` state, through the same bridge (ADR-0021) | `POST …/loops/:scope/…` |
| The configuration diagnosis | `setup-project/doctor.py --json` | `POST …/setup-check` |
| The project's keys, identity and sources | The skill's `doctor.py` and `config.py`, through the `apps/daemon/bridge/setup_project.py` bridge | `GET …/setup` |
| The personal notes that contradict the team | `setup-project/conflicts.py --json` | `GET …/setup` |
| The connections, one real reading per source | `queue/collect.py`, with the sources the project declares | `POST …/connections/check` |
| The team adapter | `.claude/projeto.json` and the schema the skills bring | `GET …/adapter` |

The complete routes are in [`api.md`](api.md).

The rule that holds this: **Crowd Control never reimplements what a skill script does.** If the screen needs a piece
of data the script does not return in JSON, the fix is in the script, in the skills repository.

## Setup through the screen

There are two step screens. Both can be reopened at any time, and each step can run again without damage.

What requires typing in a terminal (signing in to an account, running a tool's fix) does not run on the screen. The
screen asks the service for the opening and receives the id. Inside VS Code, it sends the id to the extension, which
opens the terminal with the command the service kept. In a browser, the screen shows the folder and the command, with
the copy button. In both cases, the "Conferir" ("Check") button reads the state again. The screen never sends a command
([ADR-0024](decisions/adr-0024-terminal-embutido.md), a rule kept by ADR-0029).

### Machine setup

It lives at `/setup`.

| Step | What it does |
|---|---|
| 1. Claude Code | Says whether `claude` is installed and its version. Lists the accounts and who signed in to each one. "Entrar no terminal" ("Sign in in the terminal") opens an account's login |
| 2. Projects | Shows the projects folder, which can be changed. Lists the subfolders with `.claude/projeto.json` and adds each one with a click |
| 3. Skills' Python | Shows the Python that runs the skills and the others found on the machine. The person picks one from the list, and it takes effect without restarting |

The accounts have their own screen, at `/accounts`. The notices live at `/settings`.

### Project setup

It lives at `/projects/<id>/setup`. It does on the screen what the setup skill does in the terminal, step by step. Each
step's state is a core rule (`packages/core/src/setup.ts`), and the first missing one opens on its own.

| Skill step | On the screen | Who runs it |
|---|---|---|
| Tools | Each missing item, required and optional, with the fix the skill gave. When the fix is a command, it shows with the "Abrir no terminal" ("Open in the terminal") button | The service runs `doctor.py --json` and keeps the command |
| Keys | A masked field per key, with the text on where to get it and "Usar o padrão do ambiente local" ("Use the local environment default") when the project has one | The service writes to the environment file, with 0600 ([ADR-0025](decisions/adr-0025-segredo-e-escritas-do-setup.md)) |
| Who you are | The user on the code host and the e-mails, already filled with what the machine knows | The service merges into `projeto.local.json` |
| Personal notes | Each conflicting line, with the team rule beside it. Remove or move to `.claude/notas/pessoal.md`; keeping is doing nothing | The service applies only what was chosen, in the project file. The global file is only shown |
| Proof | One real reading per source, with the result of each one | The service runs `collect.py` |

The **Conexões** ("Connections") tab shows the last proof and runs another. Each source says whether it answered,
failed or is not configured. A missing key, or one the source refused, leads to its field. A certificate that Python
refused leads to the Python choice, in the machine setup.

Two skill rules apply the same on the screen:

- **A secret never shows.** After writing, the screen shows only the key name and "gravada" ("saved").
- **Before writing a key, check that the environment file is outside git.** If it is not, the screen stops, and says
  why before the person types.

`doctor.py` exits with code 1 when something is missing. The service reads the answer anyway: it is the machine that
needs the screen.

### The team adapter

It lives at `/projects/<id>/adapter`. A repository without `projeto.json` does not use the skills yet. The screen writes
the adapter in steps, generated from the schema the skills bring: a new block in the schema becomes a new field, with
no code. Before writing, the screen shows the whole file.

## Improvements requested in the skills repository

They are small and do not break whoever uses the skills in the terminal.

1. A `schema_version` field in every JSON output, so Crowd Control knows what it is reading.
2. In `doctor.py --json`, the whole table, row by row, and not only what is missing. Today the screen shows only what
   is missing, and the setup bridge reads the keys through the script's `env_keys`.
3. JSON output in the scripts that today only write text for people.
4. The loop flow in JSON (`ledger.py <escopo> flow --json`): items, lanes, dependencies, questions and what can
   start now.
