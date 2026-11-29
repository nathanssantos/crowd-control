# ADR-0024 — Embedded terminal only for what the panel proposes

- **Status:** accepted
- **Does not apply in this repository since ADR-0029**, except the rule on where the command is born: the screen
  sends the id, and the command is born in the service
- **Date:** 25/11/2026

## Context

Part of the setup requires typing at a prompt: signing in to a Claude Code account, signing in to `gh`, installing a
Node version with `nvm`. Until now the panel showed the command and told the person to open a terminal. The plan asks
for a terminal inside the settings screen.

A terminal in the browser is the most dangerous feature the service can have. If any page can open one, it runs
whatever it wants on the machine.

## Decision

1. **The screen never sends a command.** It asks for a terminal by what it is for: signing in to an account
   (`account_login`, with the account id) or fixing an item of the diagnosis (`setup_fix`, with the project and the
   item's name). The service builds the command on its side.
2. **An item's command comes from the skill's diagnosis.** The service only offers a fix when the whole text, or a
   single stretch between backticks, is a setup command: it starts with a known program (`gh`, `nvm`, `claude`,
   `brew`, `npm`, `az` and a few others), carries a setup verb (`login`, `install`, `add`, `use`) and has only simple
   words. Chaining commands, redirecting, substituting, or leaving a `<valor>` to fill in disqualifies it. The rule
   lives in `packages/core/src/setup.ts`, with a test.
3. **Opening is an explicit click, with the command in view.** The item's row shows the command before the button.
4. **The command runs in the person's shell, with their profile** (`zsh -l -i -c`), so their `nvm` and `PATH` apply.
   The environment loses the variables of the panel, of a parent agent and of the package manager.
5. **Opening takes two steps.** The request returns a ticket that is valid once and for 30 seconds. The process is
   only born when the screen connects the ticket's WebSocket, at the screen's size.
6. **The same protection as the whole API.** The installation cookie, a known `Host` and the panel's `Origin`, also on
   the WebSocket.
7. **It closes with the panel.** Closing the tab, leaving the settings screen or losing the connection ends the
   command. Stopping the service ends all of them. At most four at the same time.
8. **Every opening goes into the audit,** as an event: what it was for, the command, the folder, how it ended and the
   exit code. What was typed and what the command answered are never recorded.
9. **xterm.js and node-pty, with pinned versions** (`@xterm/xterm` 6.0.0, `@xterm/addon-fit` 0.11.0, `node-pty`
   1.1.0). xterm stays in a chunk of the panel loaded only when the terminal opens.

## Consequences

- A project can propose a setup command in its own adapter. Whoever decides to run it is the person, seeing the
  command. It is the same level of trust as running the project's `doctor.py`, which the panel already runs.
- `node-pty` 1.1.0 publishes the macOS `spawn-helper` without execute permission. The service fixes that on first
  use.
- The terminal accepts the whole keyboard, including Tab. F6 leaves it, and the screen says so.
- Windows was not proven.

## Rejected alternatives

- **A free shell on the screen.** It is exactly the remote control that security forbids.
- **Accepting the command coming from the screen, checked against a list.** The list would become the only barrier
  against a forged request. By purpose, the screen has no way to ask for anything outside what the service already
  knows.
- **Telling the person to copy the command to the system terminal.** It still applies in the dialogs, but it does not
  serve someone who does not program.
