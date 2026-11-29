# ADR-0029 — Crowd Control becomes a VS Code extension, without chat

- **Status:** accepted. The proof with two real accounts is still missing
- **Date:** 27/11/2026

## Context

The panel drove Claude Code through the screen: conversation, request, answers to questions and to permissions. In
practice, the conversation happens in the terminal, with Claude Code itself. What is missing outside the terminal is
something else: knowing when an agent is waiting, seeing the open sessions, taking care of the accounts and following
the loops.

The whole panel, as it was at `285480f`, remains in the `crowd-control-classic` repository, stopped. This repository
was born as a copy of that history.

## Decision

1. **The chat goes away.** Nothing here drives Claude Code: there is no engine, no request, no answer through the
   screen. The Agent SDK stays only for two reads of an account: who is logged in and how much it has already used.
2. **Three pieces.** The local service, one per machine (`apps/daemon`). The screens, served by the service
   (`apps/web`). The VS Code extension, which is a client of the service (`apps/extension`).
3. **What is native to VS Code:** the status bar, the sidebar lists ("Precisa de você" ("Needs you"), "Sessões"
   ("Sessions"), "Loops" and "Contas" ("Accounts")), the notifications and the terminals.
4. **What is an embedded screen:** a loop's graph, the machine and project setup, the adapter, the observation hooks,
   the accounts and the settings. The extension opens each screen in a panel, and the same screen opens in a browser.
5. **The sessions are the terminal's,** seen through the hooks of [ADR-0022](adr-0022-observation-through-command-hooks.md).
   The session of any folder shows up. The folders open in VS Code become projects on their own, and it is per project
   that the service reads the loops, the sources and the setup.
6. **The service is the one that plays the notice,** once per machine: sound and system notification, by the rule of
   [ADR-0015](adr-0015-alerts-that-call-the-person.md). The extension shows the notice in the window that has that
   session's terminal, with the "Ir para o terminal" ("Go to terminal") button.
7. **The account in use applies to new terminals.** The extension puts the account folder (`CLAUDE_CONFIG_DIR`) in the
   environment of the VS Code terminals. A `claude` typed by hand is already born in the right account.
8. **Switching accounts reopens the conversation, on its own.** The account of an open `claude` is fixed when the
   process is born. So, when the rule of [ADR-0018](adr-0018-several-accounts-and-automatic-switching.md) calls for a switch,
   the extension waits for the end of the turn, ends the `claude` and reopens the same conversation on the next
   account (`claude --resume`), without asking.

   | Situation | What happens |
   |---|---|
   | Session in a VS Code terminal, stopped at the end of the turn | Reopens on the next account |
   | Session with an agent or command in the background | Waits for it to finish. Whatever still runs stops with the process, and the reopening tells the agent so |
   | Limit hit in the middle of the turn | Reopens on the next account and tells it to continue |
   | Session in a terminal outside VS Code | Only warns, with the command to reopen |
   | All accounts at the limit | Warns once, with the time the first one comes back |

9. **The embedded terminal goes away.** Signing in to an account and fixing a setup item run in a VS Code terminal.
   The screen never sends a command: it sends the id, and the extension fetches the command from the service, which is
   where it is born ([ADR-0024](adr-0024-embedded-terminal.md), rule kept).
10. **Access.** The extension reads the token in the data folder, which only the owner opens. An embedded screen gets
    the token in the address fragment and sends it in a header. The origin and host check still applies to
    everything.
11. **The service starts with the extension and stays up.** The extension uses the service that is already running,
    if it proves it is its own (`service.json`, as in [ADR-0026](adr-0026-electron-shell.md)). Two windows use the
    same service.
12. **The extension is proven in a real VS Code.** Playwright opens the installed VS Code, with its own user and
    extensions folders, the service in simulated mode, sessions simulated by recorded hooks and a fake `claude` in the
    terminal. No proof spends tokens or touches the person's configuration.

## What stays and what goes

| Stays | Goes |
|---|---|
| Notices of an agent waiting | Conversation, request, attachment and answer through the screen |
| Terminal sessions, from all projects | Engine on top of the Agent SDK and simulated conversation engine |
| Accounts, order, projects per account, usage and switching | Project agent, task profiles, conversation history |
| Usage in view, in the status bar | Permission policy applied by the engine, triage, guided mode |
| The "Precisa de você" list | Agent cap, request queue, heavy work queue |
| Pending items from the sources and loop notices | Deliverables, cost per session, measured times |
| Loops on screen: list, graph, pause, resume, mode | Session flow as a graph, worktrees |
| Setup through the screen: machine, project, connections, adapter | To-dos, planning, meeting summary and hours |
| | Electron shell, embedded terminal and panel guides |

## Decisions that no longer apply here

They apply in `crowd-control-classic` and not in this repository: ADR-0001, 0010, 0011, 0012, 0013, 0014, 0016, 0019,
0020, 0023, 0026, 0027 (except the `connector-kit`) and 0028 (except the adapter wizard). ADR-0024 keeps only the rule
on where the command is born. ADR-0018 stays whole, with the switch through the path of item 8.

## Consequences

- The switch closes the `claude` process. Alarm, watcher and background agent of that session stop. The reopening
  asks the agent to turn back on what is still needed.
- A `claude` opened outside VS Code does not switch accounts on its own.
- The extension depends on the service being up. Without it, it says so in the status bar and tries to start it
  again.
- The embedded screens stay tested in a regular browser, through `pnpm e2e`. The proof in VS Code covers what is
  native and the embedded one.
- The token now also exists in the fragment of a local address. The fragment does not go to the server nor to the
  history of an outside browser.

## What was proven and what is missing

| Point | Status |
|---|---|
| Resuming the conversation in another account's folder, with two real accounts | **Missing.** Depends on the person signing in to the second account |
| Ending and reopening `claude` in a VS Code terminal | **Missing.** Proven with the fake `claude` and, later, with the real one |
| Service screen embedded in a VS Code panel | **Missing** |

## Rejected alternatives

- **Everything inside the extension, without a service.** Each VS Code window runs the extension again: two windows
  would play the notice twice and read usage twice over.
- **Rewriting the screens with the VS Code API.** The loop graph and the setup wizard already exist and have tests.
- **Only warning, and leaving the switch to the person.** It is what the terminal does today, and it is what the
  request wants to avoid.
- **Switching the account only for new terminals.** The session in progress would hit the limit.
