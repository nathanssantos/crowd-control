# Vision

## The problem

Work with Claude Code happens in the terminal, and that is where it should stay. What is missing sits outside the terminal:

- Several agents run at the same time, in different terminals and projects. When one stops with a question, only whoever
  is looking at that terminal sees it.
- You cannot see at a glance what is running, what is stopped and what waits for an answer.
- A Claude account hits its limit in the middle of the work, and switching accounts is done by hand.
- The loops, the machine setup and the project setup live in files and scripts that few people read.
- The pending items from the sources (a requested review, a failed pipeline) sit in other tabs.

## What Crowd Control is

Crowd Control is a VS Code extension that follows Claude Code in the terminal
([ADR-0029](decisions/adr-0029-extensao-do-vscode.md)). It has no chat: the conversation stays in the terminal. It does
four things:

1. **Calls you when an agent waits.** Sound, notification and a "Precisa de você" ("Needs you") list, with the button
   to go to the right terminal.
2. **Shows the terminal sessions**, from every project, with the state of each one.
3. **Takes care of the accounts.** The account in use applies to new terminals, and the switch near the limit reopens
   the conversation on the next account, on its own.
4. **Puts on screen what is a file today:** the loops, the machine and project setup, the team adapter and the
   observation hooks.

What already exists and what is missing, phase by phase, is in [`plano.md`](plano.md).

## Who it is for

| Profile | What they gain |
|---|---|
| Dev who already uses Claude Code in the terminal | Sees every session at once, knows who is waiting without hunting for the tab, does not stop at the account limit |
| Dev new at the office | Sets up the machine and the project through step screens, instead of reading a manual |

## Principles

These principles decide the doubtful cases. A proposal that breaks one of them needs a recorded decision
(`docs/decisions/`).

1. **The conversation belongs to the terminal.** Nothing here drives Claude Code: there is no engine, request or answer
   through the screen.
2. **VS Code does what is its own.** The status bar, the lists, the notices and the terminals are native. Only what
   needs its own design becomes a screen: a loop's graph, the wizards, the accounts and the settings.
3. **The source stays the source.** The board rules the task status. The repository rules the skills and the
   configuration. Crowd Control reads and shows. It never becomes a second truth.
4. **A skill is never reimplemented.** A piece of data is missing on the screen: the fix is in the skill's script
   ([ADR-0005](decisions/adr-0005-skill-nunca-se-reimplementa.md)).
5. **What needs you comes first.** No agent wait stays hidden, and the notice rings once per machine.
6. **Local first.** The service and the agents run on each person's machine, with their repositories and
   credentials.
7. **A secret does not pass through the model.** A key goes from the screen straight to the project file. The screen
   never sends a command: it sends the id, and the command is born in the service.
8. **Several projects, one service.** One service serves every project and every VS Code window. Each pending item and
   each session says which project it comes from.

## What stays and what left

The scope is the ADR-0029 table. Out went the conversation through the screen, the engine on the Agent SDK, the to-dos,
the planning, the hours, the worktrees, the Electron shell, the embedded terminal and the guides. The old panel stays
parked in the `crowd-control-classic` repository.

## Where each thing shows

| Place | What it shows |
|---|---|
| VS Code status bar | The connection to the service and how many things wait for you. Later, the account in use and the usage |
| "Precisa de você" list | The waiting session, the source pending item and the loop pending item |
| "Sessões" ("Sessions") list | The terminal sessions, by project |
| Screen: screen list (`/`) | The links to each screen, by project |
| Screen: loops | A project's loops and the graph of each one, with pause, resume, change mode and finish |
| Screen: machine setup | Claude Code and the accounts, the projects folder and the skills' Python |
| Screen: project setup | Tools, keys, identity, notes, proof and connections |
| Screen: adapter | The team's `.claude/projeto.json`, in steps |
| Screen: terminal sessions | The observation hooks: the exact text, write and undo |
| Screen: accounts | The order, each account's projects, check, sign in and remove |
| Screen: settings | Notices, source interval and automatic account switch |

The screens open in a browser today. In phase 4, the extension opens each one in a VS Code panel.

## Out of scope

- Talking to the agent outside the terminal.
- Running agents on a shared server.
- Replacing the board.
- Any agent engine other than Claude Code.

## Vocabulary

| Term | Meaning |
|---|---|
| Service | The local process, one per machine. The extension and the screens are its clients |
| Terminal session | A `claude` open in a terminal, observed by the hooks |
| Pending item | Something from a source or a loop that asks the person to act |
| Source | A system pending items come from: board, code hosting |
| Connector | The plugin that talks to a source |
| Loop | A piece of work with several items, driven by the loop skill, with its own record |
| Team adapter | A project's `.claude/projeto.json` |
| Terminal opening | A terminal's request to sign in to an account or fix the setup. The screen asks, the service keeps the command, the extension opens it |
