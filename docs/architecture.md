# Architecture

## Overview

Crowd Control runs entirely on the user's machine. It has three pieces
([ADR-0029](decisions/adr-0029-vscode-extension.md)):

- **The local service** (`apps/daemon`), one per machine. It owns the data.
- **The screens** (`apps/web`), served by the service. Each one opens on its own, in a browser or in a VS Code panel.
- **The VS Code extension** (`apps/extension`), a client of the service.

```mermaid
flowchart LR
  subgraph maquina["The person's machine"]
    extensao["VS Code extension"]
    telas["Screens<br/>React, Tailwind, Radix"]
    servico["Local service<br/>Node, Fastify"]
    banco[("SQLite<br/>event log")]
    terminal["Claude Code<br/>in the terminals"]
    scripts["The project's<br/>skill scripts"]
  end
  fontes["Board and code<br/>hosting"]

  extensao <-->|"HTTP and WebSocket"| servico
  telas <-->|"HTTP and WebSocket"| servico
  extensao -->|"opens"| terminal
  servico --> banco
  terminal -->|"hooks"| servico
  servico -->|"runs and reads JSON"| scripts
  scripts <--> fontes
```

Why a separate service: VS Code runs the extension again in each window. With the service, two windows use the same
state, the notice rings once and an account's usage is read once.

Nothing here drives Claude Code. The service only reads: the terminal sessions arrive through the hooks
([ADR-0022](decisions/adr-0022-observation-through-command-hooks.md)), and the Agent SDK serves only to read who is signed
in to an account and how much it used (`packages/account-probe`). The exception is the voice assistant: a session
driven by the service (`packages/assistant-brain`, [ADR-0033](decisions/adr-0033-assistant-session.md)), behind the
authorization gate ([ADR-0034](decisions/adr-0034-authorization-gate.md)).

## The local service

It is a long-lived Node process. The routes are in [`api.md`](api.md).

| Part | What it does |
|---|---|
| Workspace | Keeps the projects, the accounts, their order and the settings, as events |
| Observation | Receives the notices from the terminal hooks and keeps the state of each session |
| Accounts | Reads each account's identity and usage, at startup, every 5 minutes and on request |
| Pending items | Checks each project's sources and loops and keeps what asks the person to act |
| Loops | Reads and changes a loop's record through the skill bridge ([ADR-0017](decisions/adr-0017-loop-read-by-the-bridge.md)) |
| Setup | Runs the setup skill's diagnosis, writes keys, identity and notes, and checks the connections |
| Adapter | Reads the schema the skills bring and writes `.claude/projeto.json` |
| Terminals | Keeps the command of each terminal opening. The extension fetches the command by id |
| Notices | Plays the sound and the system notification, once per machine ([ADR-0015](decisions/adr-0015-alerts-that-call-the-person.md)) |

While it runs, the service leaves `service.json` in the data folder, with the process and the port. The extension checks
this file and the token before using a service that is already up.

## The event log

Every fact becomes an event, written in order and never changed
([ADR-0003](decisions/adr-0003-event-log-and-channel.md)). The state is a projection of this log, made by
`applyToWorkspace`, from `packages/core`. The service, the screens and the extension apply the same function.

The state has exactly: `lastEventId`, `settings`, `projects`, `accounts`, `accountOrder`, `pendings`, `dismissed`,
`limits` and `terminals`. The events are listed in [`api.md`](api.md).

What this design gives:

- **Reloading does not lose state.** The client reads the snapshot and follows the events after the last one it saw.
- **Several windows see the same thing.**
- **An old database opens the same way.** An event of a type this version does not know is skipped.

## The protocol

The pieces talk through a single contract, in `packages/protocol`, with Zod schemas:

- **Queries**, over HTTP: the workspace snapshot, the loops, the setup, the adapter, the observation.
- **Commands**, over HTTP: settings, accounts, loops, setup, terminal openings.
- **Events**, from the service to the clients, over WebSocket.

The contract has a version number. The clients check the version when they connect.

## The screens

Each screen is a route of the same single-page application. It keeps no business rule: it reads the snapshot over HTTP
and follows the events over the WebSocket. The frame is only the title and the content, plus the connection strips. The
routes:

| Route | Screen |
|---|---|
| `/` | The screen list, by project |
| `/setup` | The machine setup |
| `/accounts` | The Claude accounts |
| `/settings` | The settings |
| `/observation` | The terminal observation hooks |
| `/projects/:projectId/loops` and `/projects/:projectId/loops/:scope` | The loops and one loop |
| `/projects/:projectId/setup` | The project setup |
| `/projects/:projectId/adapter` | The team adapter |

`?theme=dark` or `?theme=light`, on any route, forces the theme. VS Code passes its own.

**The terminal by message.** A screen that needs a terminal (signing in to an account, fixing the setup) asks for the
opening at `POST /api/terminals` and receives the id. Inside VS Code, it sends the outer window the message
`{ type: 'crowd-control:open-terminal', terminalId }`. The extension fetches the command by id and opens the terminal.
In a browser, the screen shows the folder and the command, with the copy button. In both cases, the screen offers
"Conferir" ("Check").

## The extension

The details are in [`extension.md`](extension.md). In short: it finds or starts the service, follows the events, and shows
the status bar, the "Precisa de você" ("Needs you") list and the "Sessões" ("Sessions") list. Only `src/vscode` imports
the VS Code API; the rules with decisions are plain TypeScript.

## Several projects at the same time

The project is an entity from the start: every pending item and every terminal session knows which project it belongs
to. Today a project comes in through the machine setup. Per ADR-0029, the folders open in VS Code will become projects
on their own. The loops, the sources and the setup are read per project. The accounts apply to
all of them, with each one's project list ([ADR-0008](decisions/adr-0008-several-projects-on-one-machine.md),
[ADR-0018](decisions/adr-0018-several-accounts-and-automatic-switching.md)).

## Sources

The source pending items come from the project's skill scripts, through the `packages/connector-skills-bridge` bridge.
The connector contract lives in `packages/connector-kit`. The details are in [`connectors.md`](connectors.md).

## Repository structure

```
apps/
  daemon/                   o serviço local
  web/                      as telas
  extension/                a extensão do VS Code
packages/
  protocol/                 o contrato: eventos, rotas e esquemas (Zod)
  core/                     o estado e as projeções, sem dependência de fora
  account-probe/            a leitura de conta e consumo, pelo Agent SDK
  assistant-gate/           o portão de autorização do assistente, sem dependência de fora (ADR-0034)
  assistant-brain/          a sessão do assistente, pelo Agent SDK (ADR-0033)
  connector-kit/            o contrato de conector e as regras que todo conector passa
  connector-skills-bridge/  lê as fontes pelos scripts das skills
  ui/                       os componentes das telas, sobre Radix e Tailwind
e2e/                        as telas num navegador, contra o serviço simulado
e2e-vscode/                 a extensão num VS Code de verdade, e o simulador de sessões
docs/
```

## Technology choices

| Layer | Choice | Why |
|---|---|---|
| Language | TypeScript in every piece | A single contract for every side |
| Service | Node, with Fastify | Long-lived process, schema validation, WebSocket |
| Database | SQLite (`better-sqlite3`) | Zero installation |
| Real time | WebSocket for events, HTTP for commands | One channel per client, resumed from the last event |
| Screens | React, Vite, Tailwind v4, Radix Primitives | Radix is still maintained |
| Components | Own package (`packages/ui`) on top of Radix | The screens do not import Radix directly |
| Loop graph | React Flow (`@xyflow/react`), inside `packages/ui` | MIT license and keyboard by default |
| Data on the screens | TanStack Query, plus a store fed by the WebSocket | Snapshot by query, update by event |
| Extension | VS Code API, with `ws` for the events | Client of the same contract |
| Repository | pnpm and Turborepo | Several packages, one command |
| Tests | Vitest and Playwright | Playwright opens the real browser and the real VS Code |

The sources for each choice are in [`research.md`](research.md). The decisions are in [`decisions/`](decisions/).

## Quality

The gates are in [`quality.md`](quality.md). In short: strict TypeScript, lint with no comments, package boundaries
checked by a tool, tests with coverage, the screens in a browser and the extension in a real VS Code. No automated test
spends tokens.

## Platforms

The service and the screens need to run on macOS and on Windows, because the skills run on both. The Windows proof has
not been done yet.
