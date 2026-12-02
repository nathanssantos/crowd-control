# The VS Code extension

The extension is a client of the local service ([ADR-0029](decisions/adr-0029-vscode-extension.md)). It shows what the
service knows. It does not talk to Claude Code: the conversation stays in the terminal. The code is in `apps/extension`.

## How it finds the service

1. **The data folder.** `CROWD_CONTROL_HOME` applies. Without the variable, the `crowdControl.home` setting applies.
   Without either, `~/.crowd-control` applies.
2. **The announcement.** The service writes `service.json` to the folder, with the process and the port. The token is in
   `token`.
3. **The proof.** The extension only trusts a service if the process exists and if `GET /api/info` answers with that
   folder's token, in the protocol version it reads.
4. **The start.** With no announcement, or with the process dead, the extension starts the service
   ([ADR-0031](decisions/adr-0031-package-points-to-the-checkout.md)). The command comes from the
   `crowdControl.serviceCommand` setting. When empty, the repository's `bin/crowd-control` applies: the one from the
   `crowdControl.repository` setting, else the one recorded in the package, else the one the extension runs from. The
   command runs detached from VS Code, in the data folder, with `CROWD_CONTROL_HOME` pointing to it. The output goes to
   `service.log`, in the same folder. The extension waits up to 1 minute for the first answer.
   - **Node.** Before starting, the extension looks for the `.nvmrc` Node the way `bin/crowd-control` does: in the nvm
     folder, or the `node` on the PATH with the same version. Without it, the status bar says which Node is missing and
     the command to install it. Nothing starts.
   - **One start at a time.** The window that will start the service creates `service.lock` in the data folder,
     exclusively. Another window that finds the file waits for the service to answer. A file from a dead process, or
     older than one minute, counts as abandoned.
5. **Something answers and does not prove itself.** A service that rejects the token, that speaks another protocol, or
   an address that is not the service: the extension does not start another one on top. It says why and tries again.

Closing VS Code does not stop the service, not even when the last window closes. Two windows use the same service.

## How it stays up to date

- It reads `GET /api/workspace` once and opens `GET /api/events?after=<id>`, a WebSocket.
- Each event enters the state through `applyToWorkspace`, from `packages/core`.
- An event it does not know is discarded, with a warning in the output channel.
- If the WebSocket drops, it tries again after 1 s, 2 s, 4 s, up to 30 s between attempts. With the same service, it
  resumes from the last event read. With a new service, it reads the whole state again.
- No failure reaches VS Code. The extension shows the state and keeps trying.

The extension sends the token as the cookie that `/auth?token=` would write, and sends the service's own origin
(`http://127.0.0.1:<porta>`). The service requires the origin on the WebSocket.

## What each part shows

| Part | Shows |
|---|---|
| Status bar, on the left | The connection state, how many things wait for you and whether alerts are off. Clicking shows the service |
| Status bar, usage | The account in use for the window's project, with the level of the 5 h session and of the week. The tooltip lists each usage window and the time it resets. Clicking lists every account, in order of use. With no reading, it says "Sem leitura ainda" ("No reading yet") |
| "Precisa de você" ("Needs you") | The terminal sessions that are waiting, with the question or the exact command. The pending items from sources and loops, including a loop that finished. Grouped by project. Clicking a pending item opens its address in the browser. Clicking a session goes to its terminal. Each pending item has "Dispensar" ("Dismiss"). The "Dispensadas" ("Dismissed") group keeps the dismissed ones, with "Restaurar" ("Restore") |
| "Sessões" ("Sessions") | Every observed terminal session, by project, with the state, the title and the last activity. A session from a folder that is not a project sits under the folder's name |
| "Crowd Control: Atualizar" ("Refresh") | Reads the whole state again |
| "Crowd Control: Mostrar o serviço" ("Show the service") | Writes to the "Crowd Control" output channel where the service is, the process, the protocol and the state. Never the token |
| "Crowd Control: Mostrar as contas" ("Show the accounts") | The same list as clicking the usage item |
| "Crowd Control: Ligar ou desligar os avisos" ("Turn alerts on or off") | Toggles `alertsEnabled` in the service (`POST /api/settings`). It is also the bell in the "Precisa de você" title. It applies to every window and to the system alert |

The status bar has five states:

| State | Text |
|---|---|
| Searching | "Procurando o serviço…" |
| Starting | "Subindo o serviço…" |
| Connected | "Nada espera por você." or "2 coisas esperam por você." |
| Connection lost | "Sem conexão com o serviço. Nova tentativa às 15:00." |
| Down | "Serviço fora do ar. Nova tentativa às 15:00.", with the reason in the tooltip |

Each list item has a full accessible name, which includes what the row cuts off. Each item's tooltip carries the whole
text.

Dismiss and restore use `POST /api/waiting/dismiss` and `POST /api/waiting/restore`, with the key `<projeto>:<id>`.
A terminal session cannot be dismissed: it leaves the list when the person answers.

Loops and the embedded screens are under "The embedded screens", below.

## Turning a feature off

Four features can be turned off: "Precisa de você" ("Needs you"), "Sessões" ("Sessions"), "Loops" and the assistant.
A feature that is off runs nothing in the background: no timer, no file watch, no process and no network. The choice
lives in the service settings (`features` in `POST /api/settings`), so it survives a restart and applies to every
window. Every feature starts on. Turning one back on starts its pieces again, without a restart.

Where to switch:

- the "..." menu of each view: "Desligar <função>" ("Turn <feature> off") for that view, and "Ligar <função>" ("Turn
  <feature> on") for each feature that is off;
- the command palette, which shows only the command that changes the current state;
- the "Funções" ("Features") section of the settings screen.

A feature that is off takes its view out of the sidebar, through a `when` clause on the view. The assistant also takes
its status bar item, its shortcuts and its buttons on the session rows. While the assistant is off, the service refuses
any change to it (`409 assistant_off`).

Hiding a view through VS Code's own "Views and more actions" menu does not turn its feature off. VS Code does not tell
the extension that a view was hidden there: `visible` is also false when the view is collapsed or when another
container fills the sidebar. And the container's own "..." menu (`viewContainer/title`) is a proposed API, allowed only
in the debug container (checked in VS Code 1.148).

### What each feature needs

A piece shared by several features keeps running while any of them is on.

| Piece | Where | What it costs while on | Needed by |
|---|---|---|---|
| Terminal watch | service | a 15 s tick, and every hook event the terminals send | Needs you, Sessions, assistant |
| Loop watch | service | a file watch on each project's `.claude/loops`, and a check of the folders every minute | Needs you, Loops, assistant |
| Pending watch | service | a 1 min tick that reads each project's loops with Python | Needs you, assistant |
| Source collection | service | the project's collection script (Python, and the network the skill uses), every "Conferir as fontes sozinho" ("Check the sources by itself") interval | Needs you |
| Assistant | service | the persona file read every 400 ms, the helper app with the microphone and the face window, the voice process with its whisper servers, the Claude session and the spare checker session | assistant |
| Loops refresh | extension | a 1 min read of the loops of every project | Loops |
| Window alert | extension | a notification when a session starts waiting | Needs you |
| Assistant face | extension | the status bar item, the view, and the window's folders sent to the service on focus and on each connection: the focused window brings its face to the front, any other window places its face behind | assistant |

The rest is not a feature and keeps running: the connection to the service, the account usage reading (every 5 min and
after a turn, only for registered accounts), the window presence, the owner watch and the hooks installed in Claude
Code. The hooks stay installed because the person installed them. With the three features that watch the terminals
off, the service drops what the hooks send.

## The alert in the window

When a session starts waiting, a VS Code window shows a notification: the project, the session title and what it waits
for ("pergunta no terminal" ("asks in the terminal"), "pede permissão no terminal" ("asks for permission in the
terminal")). The command never goes into the alert. The "Ir para o terminal" ("Go to the terminal") button leads to the
session's terminal. With alerts off, nothing appears. The sound and the system notification stay in the service. The
extension never plays a sound.

### Which window alerts

Only one window alerts: the one that has the session's folder open, else the one that has focus, else the one that had
focus last. Each window announces itself in the data folder, and an exclusive claim ensures the alert goes out once. The
whole rule, and what it does not cover, is in [ADR-0030](decisions/adr-0030-which-window-notifies-and-acts.md).

### Go to the terminal

The extension looks, in this order, for:

1. The terminal whose shell is in the process chain of the session's `claude` (the session's `pid`, and its parents).
2. If the session says it runs in another program (`termProgram` other than `vscode`), it is outside VS Code.
3. The first terminal whose folder is the session's folder: the current folder through shell integration, or the folder
   the terminal opened in.

With none, the extension says the session is outside VS Code and shows the folder.

## Accounts in the terminal

The rules for which account applies and when to switch are those of `packages/core` (`accountForProject`,
`accountMoveFor`, `everyAccountAtLimit`), per [ADR-0018](decisions/adr-0018-several-accounts-and-automatic-switching.md) and
items 7 and 8 of [ADR-0029](decisions/adr-0029-vscode-extension.md). The extension only applies them.

### The window's folders become projects

On activation and on every folder change, the extension registers each open folder (`POST /api/projects`). A folder that
is already a project stays the same project. Closing a window never removes a project.

### A new terminal starts on the account in use

The extension puts `CLAUDE_CONFIG_DIR` in the environment of new VS Code terminals, with the folder of the account that
applies to the window's project. For this machine's account, it removes the variable: `claude` uses its usual folder.
When the account in use changes, only new terminals change. A terminal already open stays as it was, and VS Code marks
on its tab that its environment is stale. With no account that has headroom, terminals stay as they are.

### A terminal never inherits another Claude Code session

A VS Code window opened with `code` from a shell inside a running Claude Code session inherits that session's
variables. Claude Code sets them for its own child processes: `CLAUDECODE`, `CLAUDE_CODE_SESSION_ID`, the messaging
socket and token, and others. A `claude` started with them believes it is a child of that session. It does not register
as a session of its own, and other sessions cannot list it or send it a message.

- Every terminal the extension opens for a Claude session starts without them. That covers the opening the service
  asks for, the session the assistant opens and the reopen after an account switch. The command runs behind
  `env -u <variable>` for each one. The list is `INHERITED_SESSION_VARIABLES`, in
  `apps/extension/src/terminals/inherited-session.ts`.
- The service the extension starts also starts without them, so the `claude` its assistant session spawns is a
  session of its own too.
- The list holds only variables that Claude Code sets for its child processes. It never holds a setting of the person.
  `CLAUDE_CONFIG_DIR`, `ANTHROPIC_*`, a proxy, a model, `CLAUDE_CODE_EFFORT_LEVEL` and
  `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS` stay.
- In the window's other terminals, the extension empties these variables. It cannot remove them. The environment
  collection of VS Code only replaces, appends or prepends, and its `delete` drops the extension's own change, not the
  variable. So a `claude` started by hand in such a window sees each variable empty, not absent. To be rid of them, open
  VS Code from a shell outside Claude Code.
- The extension touches the window's terminals only when it inherited the variables itself. Then it writes a warning in
  its output, with their names.

### The switch reopens the conversation

When the rule tells a session to switch accounts, the window that owns its terminal acts:

1. It waits for the right moment. With the session working, or with an agent running in the background, it waits for
   the end. The "Sessões" list shows "troca para <conta> no fim do turno" ("switches to <conta> at the end of the turn").
2. It sends `SIGINT` to the session's `claude`. If it does not exit within 3 s, it sends `SIGTERM`. The shell never
   receives a signal.
3. It types into the same terminal `CLAUDE_CONFIG_DIR='<pasta>' claude --resume <sessão>`. For this machine's account,
   it types `env -u CLAUDE_CONFIG_DIR claude --resume <sessão>`, so as not to inherit any variable the terminal already
   has. Both go behind `env -u` for the variables of an inherited Claude Code session.
4. When the session comes back with the new process, it tells the service
   (`POST /api/terminal-sessions/:id/account-changed`).
5. If the turn had stopped at the limit, it types "A conta anterior chegou ao limite. Continue de onde parou." ("The
   previous account reached its limit. Continue where you stopped."). If there was an agent in the background, the same
   sentence says it stopped too.

The owning window is the one that has the terminal's shell in the `claude` process chain. The folder is never enough to
close a process.

### Outside VS Code

A session from another terminal program, or with no matched terminal, is never closed. One window shows, once per
switch, the alert with the command to reopen it and the "Copiar comando" ("Copy command") button.

### Every account at the limit

When every account that serves the sessions reaches its limit, one window alerts once, with the time the first one
comes back. The usage bar says "Todas as contas no limite" ("All accounts at the limit").

### The account list

Clicking the usage item lists the accounts. Choosing one offers "Usar primeiro" ("Use first")
(`POST /api/accounts/order`), "Ligar" ("Turn on") or "Desligar" ("Turn off") (`POST /api/accounts/:id`) and "Abrir a
tela de contas" ("Open the accounts screen"), which opens the service's `/accounts` in the browser. The token never goes
in the address: if the browser has never opened the service link, the screen asks for that link. The command "Crowd
Control: Ligar ou desligar a troca automática de conta" ("Turn automatic account switching on or off") toggles
`accountSwitching.automatic` (`POST /api/settings`).

### The proof with two real accounts

The automated proof uses a fake `claude`. The proof with the real Claude Code needs two accounts:

1. In the account list on the service screen, add the second account and run in the terminal the login command the
   screen shows (`CLAUDE_CONFIG_DIR='<pasta>' claude`, then `/login`).
2. Check both accounts in the list ("Conferir" ("Check")).
3. Open a VS Code terminal in a project folder, run `claude` and send a request.
4. In the settings, lower the 5 h session mark below the first account's current usage. At the end of the turn,
   `claude` closes and reopens with `--resume` on the other account, and the conversation continues with its history.
   Putting the other account first does not move the session: its account still has headroom.

An account with nobody signed in is never the account in use, never receives the switch and does not count as an account
with headroom.

## The embedded screens

Loops, the project setup, the adapter, the machine setup, accounts, settings and observation are service screens
(`apps/web`). The extension opens each one in a VS Code panel, one panel per screen. Opening again shows the panel that
already exists.

| Screen | Address | How to open |
|---|---|---|
| A project's loops | `/projects/:id/loops` | "Crowd Control: Abrir loops" ("Open loops") |
| One loop | `/projects/:id/loops/:scope` | Click the loop in the "Loops" list, or the loop's pending item in "Precisa de você" |
| Project setup | `/projects/:id/setup` | "Crowd Control: Configurar o projeto" ("Set up the project"), or the "Configurar o projeto" item in "Precisa de você" |
| Adapter | `/projects/:id/adapter` | "Crowd Control: Adaptador" ("Adapter") |
| Machine setup | `/setup` | "Crowd Control: Configurar a máquina" ("Set up the machine") |
| Accounts | `/accounts` | "Crowd Control: Contas" ("Accounts"), or "Abrir a tela de contas" in the account list |
| Settings | `/settings` | "Crowd Control: Ajustes" ("Settings") |
| Observation | `/observation` | "Crowd Control: Observação" ("Observation") |

A project screen uses the window's project. With more than one, the extension asks which.

### The panel

- The panel has an `iframe` with the service screen. The theme goes in the query (`?theme=dark` or `?theme=light`),
  following the VS Code theme. When the theme changes, the panel reloads the screen in the new theme.
- The token goes in the fragment (`#token=…`), never in the query. The screen reads the token, removes the fragment from
  the address, keeps the token only in memory and sends it in `Authorization: Bearer` on every call. The event channel
  opens with a ticket from `POST /api/events/ticket`. Opened in a browser, the screen keeps using the cookie, as before.
- The panel's policy only allows framing the service's origin and only runs its script, with a `nonce`.
- The service only lets VS Code frame it: `frame-ancestors 'self' vscode-webview: vscode-file://vscode-app`.

### The terminal requested by the screen

Signing in to an account and fixing a setup item run in a VS Code terminal:

1. The screen creates the opening in the service (`POST /api/terminals`) and sends the panel `{ type: 'crowd-control:open-terminal',
   terminalId }`.
2. The panel only forwards a message that comes from the service's origin. The extension checks the origin and the shape
   of the id again.
3. The extension fetches the opening (`GET /api/terminals/:terminalId`): the command and the folder. It opens a VS Code
   terminal in that folder, running that command through `/bin/sh -c`, started by `/usr/bin/env` without the variables
   of an inherited Claude Code session.
4. When the terminal closes, the extension tells the service (`POST /api/terminals/:terminalId/closed`): `exited`, with
   the code, when the command finished; `panel_closed` when the person closed the terminal.

The screen's "Conferir" button stays as it was. The extension never runs a command that did not come from the service.

### The "Loops" list

The third list shows each project's loops, through `GET /api/projects/:id/loops`: the name, the state (waiting for you,
running, paused, done) and the mode. A loop waiting for you shows its open questions, read from its ledger.
The list is read again when the service says a loop's ledger changed (`loop.changed`), when a project is added or
removed, when a loop pending item changes, when a screen panel closes and through the "Atualizar os loops" ("Refresh the
loops") button. Reading every minute stays as a fallback.

### Setup in "Precisa de você"

The extension runs the diagnosis (`POST /api/projects/:id/setup-check`) for the window's projects: on connecting, on
every folder change and on "Atualizar". A project with a required item or a missing key appears in "Precisa de você",
with "Configurar o projeto" and how many items are missing. Clicking opens the project setup.

## Talking to an agent

The request can be spoken. Dictation goes through the assistant's own voice, in the service. VS Code records nothing.

- **The microphone sits on the session.** In "Sessões" and in "Precisa de você", each session in a VS Code terminal has
  the action "Falar com esta sessão" ("Talk to this session"). It focuses the session's terminal and asks the service for
  that session's dictation (`POST /api/assistant/dictate`). While recording, the same row shows "Parar de gravar" ("Stop
  recording").
- **The sentence goes to the session, not to the assistant.** The service listens to one sentence, with a glossary built
  from the session (the project, the folder, the title and development terms), and records `assistant.dictation_heard`.
  The extension pastes the text into the session's terminal.
- **Sending is up to you.** The text goes into the Claude Code input, without Enter. Check it and press Enter.
- **A session outside VS Code has no microphone.** The text only reaches a VS Code terminal.
- **The status bar shows the recording**: "● Gravando · <projeto>" ("Recording"). Clicking stops it.
- **⌥⌘V** turns dictation on and off in the focused terminal (Ctrl+Alt+V on Linux and Windows).
- **Without the voice or with the conversation open in Claude Code**, the service refuses dictation and says why. A
  closed microphone does not refuse it: the press opens it.

The built-in VS Code dictation and the "Preparar o ditado" ("Prepare dictation") command were removed: its Portuguese did
not pass the measurement.

## The assistant

The assistant face is the service's `/assistant` screen. The same page appears in the extension's tab and in the native
helper's window. The name comes from the service settings (`assistant.name`) and goes into the tab title, the status bar
button, the alerts and the face itself. The manifest only says "Assistente" ("Assistant").

| Part | What it does |
|---|---|
| The assistant tab, first in the Crowd Control container | Shows the face of this window's assistant: the page opens with `?folder=` and the window's front folder, so a turn of another window's project never shows here ([ADR-0046](decisions/adr-0046-one-assistant-per-window.md)). The front folder is the project folder of the Claude Code session in the active terminal, and the first folder of the window when that terminal runs none; the status bar button follows it too. The configured name is in the title. The theme follows VS Code's. It starts open |
| The status bar button, on the right | The name and the state of this window's assistant. Its tooltip and accessible name also carry the title of the conversation the voice is connected to ("Conversa ligada: …"), as the face's tooltip does ([ADR-0043](decisions/adr-0043-keep-the-session-last-used.md)). At rest with the microphone closed (wake listening off and no call), it shows the closed microphone, without standing out. Waiting for you, it gets the warning background. With the Mac helper, it shows or hides the native window (`POST /api/assistant/window`). A shown window the person cannot see (minimized, on another Space, covered) comes back to the person instead of hiding. Without it, it brings the tab to the front |
| The face's speaker | Opens the volume, in percent, and the voice switch. With the voice off, or the volume at 0, the answer comes as text only |
| The items waiting for you | Each one shows the summary, the class (asks for authorization or screen only), the before and after of a setting and the Negar ("Deny") and Aprovar ("Approve") buttons. The face tells the service when the item appeared |
| "Abrir no Claude Code" ("Open in Claude Code"), on the face and in the command "Crowd Control: Abrir no Claude Code" | The service opens the conversation in a terminal and the extension shows that terminal. The face says "Aberto no Claude Code" ("Open in Claude Code") until the conversation comes back |
| "Crowd Control: Ligar ou encerrar a ligação com o assistente" ("Start or end the call with the assistant") (⌃⌥A) | A tap of the call button: it turns the call on, and a second press hangs up. VS Code does not report when the key goes up, so the shortcut does not hold. Holding for one phrase is the face button or the helper's global shortcut |
| "Crowd Control: Calar o assistente" ("Silence the assistant") (⌃⌥S) | Silences the voice of this window's assistant, never another window's. The rest goes to the caption |
| "Crowd Control: Ligar ou desligar a escuta da chamada por voz" ("Turn wake listening on or off") (⌃⌥M) | Toggles `assistant.wakeByVoice`, with an alert built from the name and the wake phrase. The mute command is gone |
| "Crowd Control: Trocar o modo do assistente" ("Change the assistant's mode") | Toggles `assistant.autonomy` between manual and automatic, with no key. The status bar button's tooltip says the mode |
| "Crowd Control: Editar a personalidade" ("Edit the personality") | Opens the `persona.md` from the assistant home in VS Code. The next utterance already uses the new text |
| "Crowd Control: Restaurar a personalidade padrão" ("Restore the default personality") | Goes back to the default text and keeps a copy of the previous one |

**The native window** belongs to the Mac helper. It opens the page with `?surface=widget` and follows its own size:

- small, it stays compact: a card with the line, the name, the state, the call and wake listening. Outside the card, the window is
  transparent;
- maximized, in full screen or resized large, it shows the whole face, with the caption, on the theme background. The
  face spans the window and grows with it, its line too, centered with the toolbar. Notices and waiting items open
  below the toolbar, and the face shrinks to make room for them ([ADR-0036](decisions/adr-0036-native-helper.md), round 14).

There is one native window for the machine. It shows the face in front. The front belongs to the VS Code window focused
last: that window claims it even without focus, and hands it to the window focused most recently when it closes. Only
the person shows or hides the native window. Focus, terminals, Spaces, displays and VS Code windows opening or closing
never change its visibility. The service remembers it across restarts. The full matrix of scenarios and transitions,
and the owner's manual checklist, are in
[ADR-0057](decisions/adr-0057-where-the-compact-widget-shows-and-hides.md).

The face's controls are small icons, with no text and no background, with the tooltip on mouse hover and on keyboard
focus. The line has the same drawing everywhere. It keeps the same height everywhere except in the large native
window, where it grows. Only what surrounds it changes. The line's color is a single parameter, which today comes from the theme.

The VS Code floating window was removed, with the three `workbench.action.*` commands it used.

**The command channel.** The assistant asks the VS Code windows for what only they can do. The service records
`assistant.command_requested`, and the right window claims the command (`POST /api/assistant/commands/:id/claim`) and
returns the result (`…/result`):

| Command | Who claims it | What the window does |
|---|---|---|
| `type_into_session` | The window that owns the session's terminal | Pastes the text into the terminal and presses Enter |
| `focus_terminal` | The window that owns the session's terminal | Shows the terminal |
| `open_session` | The window with the project folder open; with none, the one that has focus (ADR-0030) | Opens a terminal exactly in the requested folder, with the account's config folder, and runs `claude` with the request as the first message |

## The assistant simulator

```
pnpm sim:assistant <cenário> [--home <pasta>] [--port <n>] [--text <frase>] [--by <nome>] [--duration <ms>]
```

It only works with the service in simulated mode. It drives the fake microphone through `POST /api/assistant/simulate`.

| Scenario | What happens |
|---|---|
| `talk` | A tap of the call button |
| `wake` | The wake phrase. It only wakes with the voice wake word on |
| `say` | One sentence into the microphone. With the microphone closed, nobody hears it |
| `speak-over` | One sentence over its voice (`para`, if nothing is said) |
| `noise` | A short noise, with no sentence |
| `mic-taken`, `mic-released` | Another process takes and releases the microphone |
| `conversation` | Press, sentence and the wait for the answer |
| `story-and-stop` | Asks for a story and says stop in the middle |

## How to run in development

The service the extension uses is the one from the data folder. To avoid using yours, point `CROWD_CONTROL_HOME` to
another folder before opening VS Code.

With F5:

1. Open the `apps/extension` folder in VS Code.
2. Press F5. The "Crowd Control" configuration compiles and opens a window with the extension.

From the command line:

```
pnpm --filter crowd-control build
code --extensionDevelopmentPath="$PWD/apps/extension" <pasta de um projeto>
```

Neither of them installs the extension in your VS Code.

## The package

```
pnpm --filter crowd-control package
```

It produces `apps/extension/dist/crowd-control.vsix`, with `@vscode/vsce`. The package carries only the extension and
records the folder of the repository it came from ([ADR-0031](decisions/adr-0031-package-points-to-the-checkout.md)). To
install it in your VS Code:

```
code --install-extension apps/extension/dist/crowd-control.vsix
```

Moved the repository? Set `crowdControl.repository`, or build the package again.

## The proofs with the real Claude Code

The automated proof never runs the real `claude`. These are up to you, after installing the package.

**The hooks and the "Sessões" list**

1. Open the observation screen (command "Crowd Control: Observação") and install the hooks.
2. Open a VS Code terminal in a project folder and run `claude`.
3. Send a request. The session appears in "Sessões", inside the project, with its state.
4. Ask for something that needs permission. The session appears in "Precisa de você", and the alert calls in the window.

**The switch between two accounts**

1. On the accounts screen, add the second account and sign in through the command the screen shows.
2. Check both in the list ("Conferir"). Both must show who signed in.
3. Open a VS Code terminal, run `claude` and send a request.
4. In the settings, lower the 5 h session mark below the first account's current usage.
5. At the end of the turn, `claude` closes and reopens with `--resume` on the other account. The conversation continues
   with its history.

Putting the other account first is not enough: a session whose account still has headroom stays where it is.

**Talking to a session**

1. Start the service in `native` mode, with the voice installed (`pnpm helper:build` and `pnpm voice:setup`).
2. Open `claude` in a VS Code terminal. In "Sessões", click the session's microphone.
3. The first time, macOS asks for microphone access for the helper.
4. Speak the request in Portuguese. Check the text in the `claude` input before pressing Enter.
5. Note how the text came out, especially the English terms.

The rules with decisions (what the bar says, which items the list has) are plain TypeScript, in `src/service` and
`src/views`, tested with `pnpm --filter crowd-control test:coverage`. Only `src/vscode` imports `vscode`, and the lint
rejects the import anywhere else.

## The proof in a real VS Code

```
pnpm e2e:vscode
```

- It compiles the extension and starts the simulated service (`CROWD_CONTROL_ENGINE=scripted`) on port 4341, with the
  data folder in `.local/e2e-vscode/home`.
- The proof's four ports (4341 to 4344) come from a single base. Two rounds at the same time, in different worktrees,
  need another base: `CROWD_CONTROL_VSCODE_E2E_PORT_BASE=4361` uses 4361 to 4364.
- It opens the VS Code installed by Playwright, with its own user and extensions folders in `.local/e2e-vscode/`.
  Another executable: `CROWD_CONTROL_VSCODE`.
- The environment of the opened VS Code is cleaned of `VSCODE_*`, `ELECTRON_*`, `TERM_PROGRAM*` and `CROWD_CONTROL_*`.
  Without that, a test run from a VS Code terminal attaches to the window of whoever runs it.
- It simulates sessions through hooks and checks the "Sessões" list, the "Precisa de você" list and the status bar, with
  the simulated account's usage.
- It checks the alert: the notification appears, and "Ir para o terminal" focuses the terminal whose process was sent to
  the simulator. With alerts off, nothing appears. With two windows, it appears once.
- It reads pending items from the service fixtures (`apps/daemon/fixtures`), dismisses one and restores it.
- The proof's terminal is a zsh without the configuration of whoever runs it (empty `ZDOTDIR`).
- A second proof lets the extension start its own service, on port 4342, and start it again when it dies.
- A third uses another simulated service, on port 4343, with two accounts. An account's usage is set through the
  `scripted-usage.json` file in its folder, which only simulated mode reads. A fake `claude` (`e2e-vscode/fake-claude.ts`),
  first on the PATH of the proof's terminal, records the arguments and the account folder in
  `.local/e2e-vscode/fake-claude.jsonl` and sends the hooks with its own process. The proof checks the new terminal's
  account, the switch at the end of the turn, the wait for the agent, the continuation after the limit, the outside
  session and the all-at-the-limit alert. Before typing `claude`, it checks that the terminal's `claude` is the fake
  one.
- A fourth uses the same service as the third, in a project with the fixtures' loop. It checks the "Loops" list with
  the open question, the loop screen with the graph inside the panel, changing the mode, resuming and pausing from the
  screen (the loop's ledger changes), the screen following the theme change and signing in to an account from the
  machine setup, which opens a VS Code terminal with the service's command and records how it ended.
- Every proof terminal has the fake `claude` first on the PATH, through `terminal.integrated.env`, and the proof's VS
  Code runs with `--force-disable-user-env`, without reading the shell environment of whoever runs it. Without that, a
  terminal opened through `/bin/sh -c` reached the real `claude`.
- A fifth installs the `.vsix` package in an extensions folder only for the proof (`code --install-extension` with
  `--extensions-dir`), without development mode. Two windows opened at the same instant, each with its own user folder,
  start a single service, on port 4344: one starts it and the other waits. The window's folder becomes a project, the
  simulated session appears in "Sessões", and closing both windows leaves the service running. The reopened window
  shows the same session.
- A sixth opens a fake `claude` in a terminal and talks to it through the session's microphone, with the service's
  simulated voice. The proof checks the focused terminal, the status bar, the dictation in the service state, the words
  in the fake `claude` input and that no Enter went out. Then it checks the key and the click on the status bar. The
  fake `claude` reads the terminal key by key and records what was typed without Enter.
- In the same window, the command channel: `type_into_session` pastes and sends, `focus_terminal` shows the terminal and
  `open_session` opens a terminal in the requested folder, with the account and the request, and the new session appears
  in "Sessões" under that project.
- Every proof window checks, before opening, that the `claude` on its PATH is the fake one. If the real one can be
  reached, the proof fails.
- Every proof window has its own shared folder (`--shared-data-dir`). Without it, VS Code opens the `~/.vscode-shared`
  of whoever runs it. If the window's log shows another shared folder, the proof fails.
- `pnpm e2e:vscode` builds the screens and the package first, because the proof's service serves the screens.
- Screenshots go to `.local/shots/vscode/`.
- An assistant proof, on the first proof's service, in its own folder: the tab shows the face with the configured name,
  the talk shortcut and a simulated sentence reach the caption, "para" cuts the voice and the rest stays in the caption,
  the mute shortcut toggles wake listening and the talk shortcut toggles the call, the simulated wake word does not wake
  with wake listening off, the name change updates the tab, the button, the face and the alerts, and the edited
  persona reaches the next answer, with a broken header keeping the last valid one. Then: the volume and the voice switch, an item approved by
  click, the conversation opened in Claude Code and the status bar button without and with the simulated helper.
- It closes only the VS Code it opened and checks that no process with that user folder was left.

VS Code windows appear on the screen during the proof.

## The session simulator

```
pnpm sim:session <cenário> [--home <pasta>] [--port <n>] [--session <id>] [--cwd <pasta>] [--pid <n>]
                           [--config-dir <pasta>] [--term-program <nome>] [--pause <ms>]
```

It sends the notices that Claude Code hooks would send to `POST /hooks/observation`, with the hooks secret of that data
folder (`hook-secret`). It is for watching the extension react without a real `claude` and without spending tokens.

| Scenario | What the session does |
|---|---|
| `start` | Starts |
| `work` | Receives a request and works |
| `ask` | Asks, with two options |
| `permission` | Asks for permission for a command |
| `answer` | Receives the answer |
| `finish` | Ends the turn |
| `end` | Exits |
| `full` | All of them, in order, with a pause between them |

The port comes from the folder's `service.json`, if `--port` is not given. The process (`--pid`), the account folder
(`--config-dir`) and the terminal program (`--term-program`, `vscode` by default) go in the same headers the hooks send.
Without `--pid`, the session does not disappear when the simulator ends. With `--pid`, the service removes the session
when that process dies.
