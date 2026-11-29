# Crowd Control

A VS Code extension that follows Claude Code in the terminal. The conversation stays in the terminal, with Claude Code
itself. Crowd Control shows what sits outside it: who waits for you, the open sessions, the accounts and the loops.

What it does once the five phases close:

- **Notices of a waiting agent.** A session that asks a question or asks for permission calls you, with sound and
  notification.
- **The terminal sessions, from every project.** Each one with its state, title and last activity.
- **Claude accounts.** Order of use, each account's projects, usage and automatic switch near the limit.
- **Usage in sight**, in the status bar.
- **"Precisa de você" ("Needs you").** The waiting session, the source pending item and the paused loop, in a single list.
- **Loops on screen.** The list, the item graph, pause, resume and change mode.
- **Setup through the screen.** The machine, the project, the connections and the team adapter.

The decision is in [ADR-0029](docs/decisions/adr-0029-extensao-do-vscode.md).

## Status

The five phases are done. The extension shows the status bar with the usage, the "Precisa de você", "Sessões"
("Sessions") and "Loops" lists, the notices in the window, the account in use in new terminals and the account switch
that reopens the conversation. The loops, setup, accounts, settings and observation screens open in VS Code panels, and
also in a browser. It installs through a `.vsix` package. The request can be spoken, through VS Code dictation, with the microphone in each session. Missing are the proofs with the real Claude Code: the hooks in a VS Code terminal and the switch
with two accounts. The list is in [`docs/extensao.md`](docs/extensao.md) and the rest in [`docs/plano.md`](docs/plano.md).

## The three pieces

| Piece | Where | What it does |
|---|---|---|
| Local service | `apps/daemon` | One per machine. Keeps the projects, the accounts and the settings, observes the terminal sessions, reads the loops and the sources and plays the notices |
| Screens | `apps/web` | Loops, setup, adapter, observation, accounts and settings. The service serves the screens, and each one opens on its own |
| Extension | `apps/extension` | Client of the service. The status bar, the sidebar lists, the notices in the window, the account in the terminals and the screens embedded in panels |

## Install from scratch

The steps are for macOS, in a terminal.

1. **Apple's tools.** They bring `git` and the Python the skills use.

   ```
   xcode-select --install
   ```

2. **Node**, at the version in `.nvmrc`. The simplest way is nvm. Close and open the terminal after installing nvm.

   ```
   curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
   nvm install 24.18.0
   ```

3. **pnpm**, on the Node you just installed:

   ```
   npm install --global pnpm
   ```

4. **Claude Code, with login.** Crowd Control reads the login Claude Code keeps on the machine. It never asks for a
   password.

   ```
   npm install --global @anthropic-ai/claude-code
   claude
   ```

   Log in when it asks, and close with `/exit`.

5. **VS Code**, at version 1.146 or newer.

6. **This repository.** Clone it and install the dependencies:

   ```
   pnpm install
   ```

## Install

The package carries only the extension. The service starts from this repository, on the Node from `.nvmrc`
([ADR-0031](docs/decisions/adr-0031-pacote-aponta-para-a-checkout.md)).

```
pnpm --filter crowd-control package
code --install-extension apps/extension/dist/crowd-control.vsix
```

Open a project folder in VS Code. The extension starts the service, if it is not up, and the folder becomes a project.
Without the right Node, the status bar says which one is missing. Two windows use the same service, and closing VS Code
does not stop it.

Moved the repository? Adjust `crowdControl.repository`, or build the package again. The proofs with the real Claude
Code are in [`docs/extensao.md`](docs/extensao.md).

## How to run

**The service.** It starts on its own with the extension. To start it by hand:

```
./bin/crowd-control
```

The command picks the right Node, builds the screens and starts the service at `127.0.0.1:4317`. It prints a link with
the installation token. Open that link once in the browser: it stores the access and opens the screen list.

**The extension, in development.** Open the `apps/extension` folder in VS Code and press F5. Or run:

```
pnpm --filter crowd-control build
code --extensionDevelopmentPath="$PWD/apps/extension" <pasta de um projeto>
```

The extension finds the service through the data folder (`~/.crowd-control`). With no service up, it starts one. The
details are in [`docs/extensao.md`](docs/extensao.md).

**The team's project.** Open the machine setup, from the screen list. It finds the projects with the team adapter in
the projects folder and adds each one with a click. Then the project setup shows what is missing.

The project's skills come with its repository, in `.claude/skills`. Yours live in `~/.claude/skills`.

What is specific to the machine lives in `~/.crowd-control/env`, one variable per line. [`docs/api.md`](docs/api.md)
lists all of them. The most common case: on a network that swaps the connections' certificate, the new Python refuses
the certificate, and reading the sources fails. Point to the system Python:

```
CROWD_CONTROL_PYTHON=/usr/bin/python3
```

To develop the screens, `pnpm dev` starts the service and the screens with reload.

## How to test

| Command | What it proves |
|---|---|
| `pnpm gate` | The whole gate: formatting, lint, types, boundaries, tests with coverage and build ([`docs/qualidade.md`](docs/qualidade.md)) |
| `pnpm e2e` | The screens in a browser, against the simulated service |
| `pnpm e2e:vscode` | The extension in a real VS Code, opened by Playwright |
| `pnpm sim:session <cenário>` | Sends a simulated session's notices to the service, without `claude` and without spending tokens |
| `pnpm sim:assistant <cenário>` | Drives the assistant's fake microphone: wake word, sentence, noise, another process on the microphone |

No automated test spends tokens or touches your configuration.

## Code map

| Folder | What it has |
|---|---|
| `packages/protocol` | The contract between the pieces: events, routes and Zod schemas |
| `packages/core` | The workspace state, built from the events. Pure, with no outside library |
| `packages/account-probe` | Reads who is signed in to an account and how much it used. The only package that imports the Agent SDK |
| `packages/connector-kit` | The source connector contract and the test every connector passes |
| `packages/connector-skills-bridge` | Reads the sources through the project's skill scripts |
| `apps/daemon` | The local service |
| `packages/assistant-runtime` | The assistant's conversation: the states, the rules for listening and staying quiet, the voice and brain ports and the scripts of the simulated mode |
| `packages/ui` | The screens' components and icons, on Radix and Tailwind |
| `apps/web` | The screens |
| `apps/extension` | The VS Code extension |
| `e2e` | The screens' end-to-end tests |
| `e2e-vscode` | The proof in a real VS Code and the session simulator |
| `bin/crowd-control` | Starts the service with the right Node |
| `tools` | The lint rule that refuses comments |

## Where to read

| Document | Answers |
|---|---|
| [`docs/visao.md`](docs/visao.md) | What it is, who it is for and the principles that settle doubts |
| [`docs/arquitetura.md`](docs/arquitetura.md) | The pieces, how they talk and the technical base |
| [`docs/extensao.md`](docs/extensao.md) | The extension, the proof in a real VS Code and the session simulator |
| [`docs/skills-e-setup.md`](docs/skills-e-setup.md) | What Crowd Control reads from the skills and how the setup becomes a screen |
| [`docs/fluxos.md`](docs/fluxos.md) | How a loop's graph is built |
| [`docs/conectores.md`](docs/conectores.md) | The connector contract and the bridge to the skills |
| [`docs/desenho.md`](docs/desenho.md) | The font, the state colors and the weight of each thing on the screens |
| [`docs/acessibilidade.md`](docs/acessibilidade.md) | The screens' audit |
| [`docs/seguranca.md`](docs/seguranca.md) | The threats and the controls |
| [`docs/qualidade.md`](docs/qualidade.md) | The repository's gates |
| [`docs/api.md`](docs/api.md) | The local service's routes |
| [`docs/plano.md`](docs/plano.md) | The phases and the proof of each one |
| [`docs/pesquisa.md`](docs/pesquisa.md) | The survey, with the sources |
| [`docs/decisions/`](docs/decisions/) | The recorded decisions, one per file |

## Decisions that apply here

| # | Decision |
|---|---|
| [0002](docs/decisions/adr-0002-servico-local-e-painel-web.md) | Local service separate from the screen |
| [0003](docs/decisions/adr-0003-registro-de-eventos-e-canal.md) | Event log as the source of the state |
| [0004](docs/decisions/adr-0004-conector-com-contrato-e-ponte-para-as-skills.md) | A source is a connector, and the first one is the bridge to the skills |
| [0005](docs/decisions/adr-0005-skill-nunca-se-reimplementa.md) | A skill is never reimplemented |
| [0006](docs/decisions/adr-0006-base-tecnica.md) | Technical base |
| [0007](docs/decisions/adr-0007-autenticacao-do-claude.md) | Claude authentication (open for the office) |
| [0008](docs/decisions/adr-0008-varios-projetos-numa-maquina.md) | Several projects on one machine |
| [0009](docs/decisions/adr-0009-fluxo-generico-de-varias-fontes.md) | Generic flow: one model, several sources |
| [0015](docs/decisions/adr-0015-avisos-que-chamam-a-pessoa.md) | Notices that call the person |
| [0017](docs/decisions/adr-0017-loop-lido-pela-ponte.md) | The loop is read through a bridge, with the skill's own code |
| [0018](docs/decisions/adr-0018-varias-contas-e-troca-automatica.md) | Several Claude accounts, with an order of preference and automatic switch |
| [0021](docs/decisions/adr-0021-pausar-retomar-e-trocar-o-modo-pela-tela.md) | The screen pauses, resumes and changes the mode of a stopped loop |
| [0022](docs/decisions/adr-0022-observacao-por-hooks-de-comando.md) | Terminal sessions observed through command hooks |
| [0024](docs/decisions/adr-0024-terminal-embutido.md) | Only the rule for where the terminal command is born |
| [0025](docs/decisions/adr-0025-segredo-e-escritas-do-setup.md) | A secret typed on the screen and the setup's writes |
| [0027](docs/decisions/adr-0027-fontes-pelo-kit-plano-horas-e-triagem.md) | Only the connector kit |
| [0028](docs/decisions/adr-0028-pronto-para-o-escritorio.md) | Only the adapter wizard |
| [0029](docs/decisions/adr-0029-extensao-do-vscode.md) | Crowd Control becomes a VS Code extension, with no chat |
| [0030](docs/decisions/adr-0030-qual-janela-avisa-e-age.md) | Which VS Code window notifies and acts |
| [0031](docs/decisions/adr-0031-pacote-aponta-para-a-checkout.md) | The extension package points to the checkout, without carrying the service |
| [0032](docs/decisions/adr-0032-falar-com-um-agente.md) | Talking to an agent through VS Code dictation |

The other decisions apply in the `crowd-control-classic` repository, where the old panel stayed parked.
