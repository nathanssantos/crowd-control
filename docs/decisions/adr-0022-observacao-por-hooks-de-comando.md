# ADR-0022 — Terminal sessions observed through command hooks, with the secret outside the file

- **Status:** accepted
- **Date:** 25/11/2026

## Context

Whoever opens Claude Code in the terminal wants to see those sessions in the panel, next to the ones the panel
drives. Claude Code reports what happens through hooks, configured in `~/.claude/settings.json`. The plan predicted
`http` hooks.

Three facts weighed against `http`, checked in the hooks documentation on 25/11/2026
(https://code.claude.com/docs/en/hooks.md):

- The session start event (`SessionStart`) only accepts command hooks. Without it, the session only shows up at the
  first request.
- A connection failure of an `http` hook is an error the terminal shows. With the panel closed, every terminal session
  would show that error.
- The `http` header carries the secret written in `settings.json` itself, a file many people keep in a configuration
  repository.

Measured on 25/11/2026, with Claude Code 2.1.332 in a temporary home folder and a simulated local API, without login
and without spending tokens:

- Command hooks fire in the terminal, and the hook's parent process (`$PPID`) is `claude` itself.
- The question with options (`AskUserQuestion`) arrives through the permission request event (`PermissionRequest`),
  with the text and the options.
- The end of a tool batch (`PostToolBatch`) arrives after the person's answer.
- The session shows up in the panel, waits for the answer with the exact command, goes back to work after the answer
  and disappears when the person exits.

## Decision

1. **Command hooks, asynchronous.** Each hook calls `curl` with a configuration file and sends the hook's input as the
   body. The terminal does not wait for the panel. The session end hook is the only synchronous one, with a 2 s
   deadline, so the notice goes out before the process closes.
2. **The secret lives outside `settings.json`.** It stays in a panel file (`<dados>/hooks/observation.curl`), with
   permission for the owner only. The command written to `settings.json` cites only the path.
3. **The hook never fails.** The command ends with `true` and discards the output. With the panel closed, nothing
   shows up in the terminal.
4. **No proxy.** `curl` runs with `-q` (without the person's `.curlrc`) and `noproxy = "*"`, so the secret does not go
   out through a proxy on the machine.
5. **The panel's own sessions stay quiet.** The panel sets `CROWD_CONTROL_MANAGED=1` in the environment of the
   sessions it drives, and the hook sends nothing when it sees that variable. Measured on 25/11/2026: with the hooks
   installed, a panel session sent no notice.
6. **Ten events:** start, the person's request, permission request, end of tool batch, notification, end of turn,
   turn failure, subagent start and end, session end.
7. **The address only receives.** `POST /hooks/observation` stays outside the API, asks for the hooks' secret, refuses
   browser requests (with `Origin`) and always answers empty. Nothing that arrives there starts an agent, approves a
   permission or answers a question.
8. **Any folder.** Since [ADR-0029](adr-0029-extensao-do-vscode.md), the session of a folder that is not a registered
   project's, nor one of its worktrees, is also recorded, without a project and with the folder. It gets the project
   when the folder is registered. The title, the question and the command go through a filter that masks passwords
   and tokens.
9. **The installation shows first and writes only on click.** The screen shows the file, the exact text that goes in,
   how many of the person's hooks stay, where the secret is and where the copy is. Writing asks for the fingerprint of
   the file shown: if the file changed since then, nothing is written.
10. **Merge, never overwrite.** The person's hooks stay, including on the same event. Before writing, the panel keeps
    the file as it was. Undo returns the file byte for byte when nobody touched it afterwards; otherwise, it removes
    only the panel's hooks and leaves the rest.
11. **Minimum version.** The panel refuses to install on a Claude Code older than 2.1.332, the version in which the
    events were proven. A version that does not know an event may discard the whole configuration file.
12. **The account folder and the terminal go along.** Besides the process (`x-crowd-control-pid`), the command sends
    two headers, read at the moment the hook runs: `x-crowd-control-config-dir` with `${CLAUDE_CONFIG_DIR:-}` and
    `x-crowd-control-term-program` with `${TERM_PROGRAM:-}`. When empty, `curl` does not send the header, and the
    session stays in this machine's account. The service translates the folder into the account that has that folder.
    This is how the extension knows which account each `claude` runs in and which terminal it is in.
13. **An old installation is recognized and replaced.** A hook that cites the panel's secret file belongs to the
    panel, whatever the rest of the text. If the text is from an earlier version, the screen says "instalado, versão
    antiga" ("installed, old version") (`outdated`). Installing again replaces the old hooks with the new ones,
    without duplicating any. The kept copy is still the one of the file before the first installation, and undo still
    returns that file byte for byte when nobody touched it afterwards.

## How the state of a terminal session is read

| Notice | State |
|---|---|
| Start | Ready |
| The person's request | Working, and the title, if there is none yet |
| Permission request | Waiting for you, with the question or the exact command |
| End of tool batch | That agent's wait ends |
| Waiting notification, with no known request | Waiting for you, with the notification's text |
| Idle terminal notification | Ready |
| End of turn | Ready. Turn failure: Failed |
| Session end, or the process disappeared | Leaves the tree |

- The process is checked by the number the hook sends, only after two notices with the same number.
- The last activity follows the date of the conversation file while a long step runs.
- After 30 minutes with no news and no checked process, the session shows as "sem notícia" ("no news"). After a day,
  it leaves.
- When the service comes back, the sessions it knew show as "sem notícia" until the next notice.
- The title comes from the name the person gave, after the first request. Claude Code's summary is not read: it would
  come through the Agent SDK, which stayed only for reading the accounts (ADR-0029).
- The question goes into "Precisa de você" ("Needs you") right away, as "responda no terminal" ("answer in the
  terminal"), without any button that answers. The system notice only plays if the wait lasts 10 s: whoever is in the
  terminal answers before that, and the panel does not play for nothing.

## Consequences

- Terminal sessions show up in the tree, on the home screen and in the attention box, read-only. The conversation is
  read through the SDK's API, as in the history.
- The panel needs `curl`, which macOS and Windows 10 ship. On Windows, the command runs in the shell Claude Code uses
  for hooks; the proof on Windows is left for the setup phase.
- A conversation open at the same time in the panel and in the terminal does not show as a terminal session.
- Terminal sessions do not enter the heavy work queue (ADR-0023).

## Rejected alternatives

- **`http` hooks.** The three facts in the context.
- **A panel script called by the hook.** It would hide what runs. The whole command stays in view in `settings.json`.
- **Reading the conversation's `.jsonl` file to know the state.** The format is not documented. The file serves only
  for the date of the last activity.
- **`claude agents --json`.** It is a research preview and lists only background sessions.
