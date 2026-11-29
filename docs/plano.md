# Plan

Crowd Control is a VS Code extension ([ADR-0029](decisions/adr-0029-extensao-do-vscode.md)). The plan has five
phases. Each phase ends with a proof, and only closes when the proof passes.

| Phase | Delivery | Status |
|---|---|---|
| 1. Slim down and get the shell standing | What left the scope leaves the code; the extension opens in a real VS Code, with the test tooling | Done |
| 2. What is native | Status bar, Precisa de você, Sessões and the notices | Done |
| 3. Accounts in the terminal | The account in use in new terminals and the switch that reopens the conversation | Done, except the proof with two real accounts |
| 4. Loops and setup | The embedded screens, the source pending items and the loop notices | Done |
| 5. Install | The extension package, the service that starts with it and the proofs with the real Claude Code | To do |

## Phase 1 — Slim down and get the shell standing

Three fronts, in parallel.

| Front | Delivery |
|---|---|
| Service | `packages/protocol`, `packages/core` and `apps/daemon` with only what stays. The session manager becomes a workspace manager, with no engine. `apps/desktop` and the two engine packages leave; a small package that reads the account and the usage stays |
| Screens | `apps/web` and `packages/ui` with only loops, setup, adapter, observation, accounts and settings. Each screen opens on its own, without the panel frame |
| Extension and test tooling | `apps/extension`, which starts or finds the service and shows the sessions; and `pnpm e2e:vscode`, which opens VS Code through Playwright |

**Proof**

- `pnpm gate` passes, with no file of what left.
- `pnpm e2e` passes with the screens that remained.
- `pnpm e2e:vscode` opens VS Code with the extension, and a simulated session shows in the session list. The window
  capture is checked by looking at it.

## Phase 2 — What is native

- Status bar: the account in use, the level of the 5-hour session and of the week, and how many things wait.
- "Precisa de você" ("Needs you"): the waiting session, the source pending item and the loop pending item, with dismiss
  and restore.
- "Sessões" ("Sessions"): every open session, by project, with the state and the subagents.
- A notice in the window that has the session's terminal, with "Ir para o terminal" ("Go to the terminal"). The bell
  turns on and off.

**Proof**

- A simulated question shows in "Precisa de você", the notice shows, and "Ir para o terminal" focuses the right terminal.
- Two open windows ring a single notice.
- With the notices off, nothing rings and nothing shows.

## Phase 3 — Accounts in the terminal

- The folder of the account in use goes into the environment of the VS Code terminals.
- The switch: at the end of the turn, close `claude` and reopen the same conversation on the next account.
- A session in an outside terminal: only the notice, with the command.
- The account list: order, each one's projects, check, turn the switch on and off.

**Proof**

- With the fake `claude`: the new terminal is born in the folder of the account in use; past 90%, the session closes at
  the end of the turn and reopens with `--resume` in the other folder; with an agent in the background, it waits.
- With two real accounts: the conversation continues on the second account with the whole history. It depends on the
  person signing in to the second account.

## Phase 4 — Loops and setup

- "Loops": the list by project, with the state. The graph opens in a panel, with pause, resume and change mode.
- Machine and project setup, connections, adapter and observation hooks, in panels.
- Account login and setup fix in a VS Code terminal, with the command coming from the service.
- Source pending items and loop notices in "Precisa de você".

**Proof**

- A real loop's graph opens embedded, and pausing changes the record. Proven by `pnpm e2e:vscode`, which also changes
  the mode and resumes through the embedded screen.
- A key typed in the setup does not show in the database, a log or a response. Proven by the service tests
  (`apps/daemon/src/setup-routes.test.ts`).
- A loop paused with a question shows in "Precisa de você" and rings once. The list is proven by `pnpm e2e:vscode`;
  the single ring, by the service tests (`apps/daemon/src/pending-watcher.test.ts`).

## Phase 5 — Install

- The `.vsix` package (`pnpm --filter crowd-control package`), which points to the checkout
  ([ADR-0031](decisions/adr-0031-pacote-aponta-para-a-checkout.md)).
- The service starts with the extension, on the Node from `.nvmrc`. Without Node, the status bar says what is missing.
- Two windows start a single service, through a lock in the data folder.
- The proofs with the real Claude Code stay with the person, through the list in `docs/extensao.md`.

**Proof**

- In a clean VS Code, installing the package and opening a folder is enough to see the sessions. Proven by
  `pnpm e2e:vscode`, which installs the package in an extensions folder used only by the proof.
- Closing and opening VS Code loses nothing. Proven by the same case: the service stays up and the session comes back.
- Two windows opened at the same instant end with one service. Proven by the same case. Without the lock, the second
  start breaks with the database busy, and the proof fails.

**Missing:** the proofs with the real Claude Code (the hooks in a VS Code terminal and the switch with two accounts).

## Open decisions

| # | Decision | Blocks |
|---|---|---|
| 2 | Publish the extension on a marketplace, or keep only the local package | Nothing, for now |

**Closed:** the service never stops on its own. It stays up after the last window closes (ADR-0029, item 11, and
ADR-0031).

## Risks

| Risk | What to do |
|---|---|
| Closing `claude` at the wrong moment loses work | The switch only acts with the session stopped, and the proof covers the background agent |
| Resuming the conversation on another account does not work as expected | Proof with two real accounts before turning the switch on by default |
| VS Code changes the window structure and the proof breaks | The proof reads by role and by accessible name, and the VS Code version used is written down |
| A Claude Code version changes the hooks | The install already refuses a version older than the proven one (ADR-0022) |
