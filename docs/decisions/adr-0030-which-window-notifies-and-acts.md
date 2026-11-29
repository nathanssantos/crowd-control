# ADR-0030 — Which VS Code window notifies and which acts on a session

- **Status:** accepted
- **Date:** 27/11/2026

## Context

Several VS Code windows use the same service ([ADR-0029](adr-0029-vscode-extension.md), item 11). Each window runs
the extension again and receives the same events. Without a rule, two windows would show the same notice, and two
could close the same `claude` to switch accounts (item 8).

Three things call for a single window:

- the notice that a session is waiting (item 6);
- switching a session's account, which closes and reopens `claude` in a terminal;
- the notice that all accounts are at the limit.

A session's terminal lives in a single window. Only that window can write to it.

## Decision

1. **Each window announces itself in the data folder.** It writes `<pasta de dados>/extension-windows/<id>.json`: the
   extension's process, the open folders, whether it has focus, when it had focus and the shell process of each of its
   terminals. It rewrites it every 30 s, on every change of focus, folder and terminal, and deletes the file on close.
   A record older than 90 s, or of a dead process, does not count.
2. **All windows do the same calculation**, with the same records:
   - **Waiting notice:** the window whose folder contains the session's folder, the deepest one. Otherwise, the window
     with focus. Otherwise, the one that had focus last. On a tie, the smallest id.
   - **Account switch:** the window that owns the terminal, that is, the one that has a shell in the process chain of
     the session's `claude`. Only it acts. With no owner, or with the session in another terminal program, nobody
     acts: the window chosen by the notice rule shows the command to reopen.
   - **All accounts at the limit:** the window with focus, or the one that had focus last.
3. **An exclusive claim guarantees only once.** Before notifying or acting, the chosen window creates a file in
   `<pasta de dados>/extension-alerts/`, named after what it is going to do (the session and the time of the wait; the
   session, the accounts and the last switch; the time the first account comes back). Creation is exclusive
   (`O_EXCL`). If the file already exists, it does nothing. A file older than a day is deleted.
4. **The session's folder is never enough to act.** Closing a process only happens by matching the shell in the
   process chain. The folder serves to choose who notifies and for "Ir para o terminal" ("Go to terminal"), never to
   close a `claude`.

## What this decision does not cover

- **Different clocks and folders.** The rule applies to windows on the same machine, with the same data folder.
- **A late record.** A window that just opened a terminal announces itself again before deciding a switch. Another
  window may read its record up to 30 s late. In the worst case, nobody acts on that event, and the decision is
  remade on the next event.
- **A frozen window.** A window that freezes with its record up to date may win the election and not notify. Its
  record disappears in 90 s.
- **Who turns off the switch.** The automatic switch obeys `accountSwitching.automatic`, by the rule of
  [ADR-0018](adr-0018-several-accounts-and-automatic-switching.md).

## Rejected alternatives

- **A field in the service saying which window notifies.** It would require the service to know the windows and their
  terminals, and it would bring back the coordination the data folder already solves, with no new route. It stays as
  a path if the windows' calculation diverges in practice.
- **Every window notifies.** Two open windows would show the same notice twice, and two could close the same
  `claude`.
- **The first window that opened is in charge.** It may have neither the folder nor the session's terminal.
- **Matching the terminal by folder to act.** Two sessions in the same folder would make the extension close the
  wrong `claude`.
