# Local service API

The typed contract is in `packages/protocol`. This document lists the addresses. Every route sits under `/api`, requires
the installation token (in the cookie or in the `Authorization: Bearer <token>` header) and returns JSON. An error returns `{ error, message }` with the matching HTTP code.

The service does not drive Claude Code ([ADR-0029](decisions/adr-0029-vscode-extension.md)). It keeps the projects,
accounts and settings, observes the terminal sessions, reads loops and sources and calls the person.

## Queries

| Route | Returns |
|---|---|
| `GET /api/info` | `ServerInfo`: the contract version (`protocolVersion`, 2 today), the last event and `webBuildId`, the version mark of the screens the service serves. An open screen compares this mark and asks to reload when it changes |
| `GET /api/workspace` | `WorkspaceState` (`packages/core`): `lastEventId`, `settings`, `projects`, `accounts`, `accountOrder`, `pendings`, `dismissed`, `limits` and `terminals` |
| `GET /api/directories?path=<pasta>` | `DirectoryListing`: the subfolders, to choose a project. Without `path`, the chosen projects folder, or the user's folder |
| `GET /api/projects/:projectId/loops` | `LoopsResponse`: the project's loops, newest to oldest, with the item count. `available: false` when the project does not have the loop skill |
| `GET /api/projects/:projectId/loops/:scope` | `LoopResponse`: a loop's ledger. `loopFlow`, from `packages/core`, turns it into a flow |
| `GET /api/projects/:projectId/adapter` | `AdapterResponse`: the project's `.claude/projeto.json`, its version and the schema the skills bring |
| `GET /api/projects/:projectId/setup` | `SetupDetailsResponse`: the keys the project asks for (name, where to get it, whether it is saved, whether it has a default), the identity and the conflicting notes. It says whether git ignores each file. It never carries a value |
| `GET /api/projects/:projectId/connections` | `ConnectionsResponse`: the last proof of the sources, or `checkedAt: null` before the first |
| `GET /api/observation` | `ObservationStatus`: whether the terminal hooks are written, the file, the exact text that goes in (`adds`), how many of the person's hooks stay, where the secret and the copy are, the Claude Code version and the last notice. Never the rest of the file |
| `GET /api/terminals` | `{ openings }`: the terminal audit, newest opening to oldest |
| `GET /api/terminals/:terminalId` | `OpenedTerminal`: the id, the command and the folder of an opening. Valid once, within 30 seconds after `POST /api/terminals`. After that, 404 |
| `GET /api/assistant` | `AssistantSnapshot`: the mode (`scripted` or `native`), the assistant settings, the wake phrases already with the name and the view (`status`, the last 30 captions, the persona read and `audioDevices`: the devices the voice uses and lists, `{input, output, inputs, outputs}` with each device `{id, name}`, or `null` while the voice does not run; each change is recorded in `assistant.audio_devices_changed`, [ADR-0048](decisions/adr-0048-choose-the-assistant-audio-devices.md)) |
| `GET /api/assistant/persona` | `PersonaView`: the path of the personality file, the numbers from the last valid header and the problem with the current file (`line`, `problem`, `setting`), or `null`. It creates the default persona file when it does not exist |

## Commands

| Route | Body | Returns |
|---|---|---|
| `POST /api/projects` | `RegisterProjectBody` | `{ project }`. The same folder registered again, written another way (trailing slash, link), returns the existing project, with no error |
| `DELETE /api/projects/:projectId` | — | 204 |
| `POST /api/settings` | `SettingsBody`, with only the fields that change | `SavedSettings`: `{ settings, lastEventId }`. `lastEventId` is the last event once the change is recorded, so a screen knows when the echo of its own change has arrived. A field that is not a setting is ignored |
| `POST /api/alerts/test` | — | 204 |
| `POST /api/accounts` | `AddAccountBody`: the account name | `AccountResponse`: the account and the command the person runs to sign in to it |
| `POST /api/accounts/:accountId` | `UpdateAccountBody`: name, on or off, and the projects it may work on | `{ account }` |
| `POST /api/accounts/order` | `OrderAccountsBody`: the ids in order of preference | `{ accountIds }` |
| `POST /api/accounts/:accountId/check` | — | `AccountResponse`: who is signed in to that account, or `identity: null`. It also reads the account's usage and records `account.usage_read` |
| `DELETE /api/accounts/:accountId` | — | 204. This machine's account cannot be removed |
| `POST /api/waiting/dismiss` | `{ key }` | 204: the item leaves the list until it changes. `key` is `<projeto>:<id>` for a pending item (`pendingKey`), or `account_signed_out:<conta>` for an account with no login |
| `POST /api/waiting/restore` | `{ key }` | 204: the item goes back to the list |
| `POST /api/projects/:projectId/pendings/check` | — | `{ pendings }`: checks the project's sources and loops now and returns what needs the person's action |
| `POST /api/projects/:projectId/loops/:scope/items/:itemNumber` | `MarkLoopItemBody`: `done`, `open` or `dropped` | `LoopResponse`, with the ledger after the change. 400 when the loop is running or the skill refuses |
| `POST /api/projects/:projectId/loops/:scope/status` | `SetLoopStatusBody`: `done` or `paused` | `LoopResponse`. Marks the loop as done, or reopens it as paused |
| `POST /api/projects/:projectId/loops/:scope/pause` | `PauseLoopBody`: the question the loop waits on, in one line | `LoopResponse` |
| `POST /api/projects/:projectId/loops/:scope/resume` | — | `LoopResponse`. Puts the ledger back to running. It does not start an agent |
| `POST /api/projects/:projectId/loops/:scope/mode` | `SetLoopModeBody`: one of the ledger's `modes` | `LoopResponse`. All three refuse with 400 when the loop is running or the skill refuses |
| `POST /api/projects/:projectId/setup-check` | — | `SetupResponse`: runs the setup skill's diagnosis. Returns what is missing, the fix for each item and the key names, never the value |
| `POST /api/projects/:projectId/setup/keys/:name` | `{ value }` or `{ useDefault: true }` | 204. Writes the key to the project's environment file, with 0600. 400 when git does not ignore the file or the value is not one line; 404 for a key the project does not ask for. The refusal never repeats the value |
| `POST /api/projects/:projectId/setup/identity` | `{ login, emails }` | 204. Merges into `.claude/projeto.local.json` |
| `POST /api/projects/:projectId/setup/notes` | `{ line, text, decision }`: `remove` or `move` | 204. Refuses if the line changed since it was read |
| `POST /api/projects/:projectId/connections/check` | — | `ConnectionsResponse`: runs the queue skill's collection with the project's sources. Each source comes with its state and, when it failed, the fix: the missing key, the rejected key or the certificate |
| `POST /api/projects/:projectId/adapter/preview` | `AdapterDraftBody`: `{ values }` | `AdapterPreview`: the exact text that would be written, the keys that stay as they are and what does not follow the schema. It writes nothing |
| `POST /api/projects/:projectId/adapter` | `WriteAdapterBody`: `{ values, version }` | `AdapterWritten`: the written text and the new version. 409 if the file changed since the version read, 400 if it does not follow the schema or there is no schema. The screen only calls it after confirmation |
| `POST /api/machine-check` | — | `MachineCheck`: Claude Code, the Pythons found, the projects folder and the subfolders with an adapter |
| `POST /api/machine/python` | `{ path }` | `{ settings }`. It only accepts a Python the check found and that serves the skills |
| `POST /api/machine/projects-folder` | `{ path }` | `{ settings }`. The folder where the folder browser starts |
| `POST /api/observation/install` | `{ fingerprint }`, the fingerprint of the file shown | `ObservationStatus`. 400 if the file changed, if it is not in the expected format or if Claude Code is too old |
| `POST /api/observation/uninstall` | `{ fingerprint }` | `ObservationStatus`. Puts the original file back when nobody touched it; otherwise, removes only the panel's hooks |
| `POST /api/terminals` | `{ purpose }`: `account_login` with `accountId`, or `setup_fix` with `projectId` and `item` | `OpenedTerminal`: `{ terminalId, command, directory }`. Records `terminal.opened`. The command is born in the service; the screen never sends one. At most four wait to be fetched at the same time |
| `POST /api/terminal-sessions/:terminalId/account-changed` | `AccountChangedBody`: `{ fromAccountId, toAccountId, reason }` | 204. The extension says it reopened the session on another account. Records `terminal.account_changed`, which shows on the session and never plays an alert. 404 for a target account that does not exist |
| `POST /api/events/ticket` | — | `EventsTicket`: `{ ticket, expiresAt }`. A ticket to open the event channel once, within 30 seconds |
| `POST /api/terminals/:terminalId/closed` | `CloseTerminalBody`: `{ end: 'exited', exitCode }` or `{ end: 'panel_closed' }` | 204. Records `terminal.closed`. 404 for a terminal that was not opened, 400 for one that already ended |
| `POST /api/assistant/talk` | `TalkBody`: `{ action }`, `press`, `release` or `tap` | 204. 409 with `error: 'unavailable'` without the voice or the brain. The call button. A `tap`, or a `release` less than 350 ms after the `press`, turns the call on or hangs it up: on, the conversation is open and the microphone hears anything said. Hanging up closes the microphone at once, but what was already said is still finished, captioned and answered, once; nothing said after it is heard. A held `press` speaks one phrase, with or without a call: the microphone opens for it and, with no call and wake listening off, closes again once it is heard. The answer is spoken |
| `POST /api/assistant/mute` | `MuteBody`: `{ muted }` | `{ status }`. Closes the microphone: `muted: true` turns wake listening (`wakeByVoice`) off, hangs up the call, silences the voice and drops the requests waiting for the turn; `muted: false` turns wake listening on. Talking and dictating still work on a closed microphone |
| `POST /api/assistant/stop` | `{ folder? }`: the folder of the face's window | 204. Silences the voice of that window's assistant, or of the one in front without a folder. It never cuts the speech of another window. The rest of the answer goes to the caption |
| `POST /api/assistant/interrupt` | `{ folder? }`, as in `stop` | 204. While that assistant's own turn runs (no project conversation attached), silences its voice, interrupts that turn and drops what waited for it. Otherwise it only silences the voice, like `stop` |
| `POST /api/assistant/attachments?folder=` | The image bytes, with an `image/*` content type | 201 `{ attachment }`: `{ id, mediaType, bytes }`. Attaches the image to the next request of that window's face, or of the one in front without a folder ([ADR-0054](decisions/adr-0054-an-image-pasted-on-the-face-goes-with-the-next-request.md)). The kind is read from the first bytes: PNG, JPEG, GIF or WebP, up to 5 MB, at most 5 per request. Refusals: 415 `not_an_image`, 413 `too_large`, 409 `too_many`, 409 `not_here` (a face that does not exist or a conversation that cannot be typed into), 409 `unavailable`. Records `assistant.attachments_changed` with `{ attachments, folder? }`; the view keeps the list in `attachments`, per window |
| `DELETE /api/assistant/attachments/:imageId?folder=` | — | 204. Removes the image from the list and deletes its file. 404 for an image that is not attached to that face |
| `POST /api/assistant/persona/restore` | — | `RestoredPersona`: `{ path, backup }`. Writes the default persona and keeps the previous text in `assistant-<hora>.md`, next to it. `backup` is `null` when there was no file |
| `POST /api/assistant/simulate` | `SimulateBody`: `wake`, `say` (`text`, `durationMs`), `noise`, `microphone_taken` (`by`), `microphone_released`, `key` (`pressed`), `propose` (`summary`, `gateClass`, `setting`), `hand_over` (`terminalId` or `null`), `helper` (`installed`), `audio_devices` (`audioDevices`, as in the view, or `null`) or `command` (`command`) | `{ heard }`. Only exists in simulated mode. It makes the fake microphone hear, puts an item in the queue, opens or closes the conversation in the terminal, fakes the Mac helper, lists fake audio devices or sends a command to the windows. With the microphone closed, `heard` is `false` and nothing happens |
| `POST /api/assistant/dictate` | `DictateBody`: `{ sessionId, action }` | 204. A session's dictation: the next sentence goes to its terminal, without Enter, and records `assistant.dictation_heard`. 409 with `error: 'unavailable'` or `'handed_over'`. A closed microphone does not refuse it: the press opens it |
| `GET /api/assistants` | — | `{ assistants }`: the assistant of the projects folder and one per project that has `.claude/assistant.md` or `.claude/assistant.local.md`, with `id`, `name` and `folder` |
| `POST /api/assistant/identity` | `IdentityPatch`: `name`, `wakePhrases`, `voice`, `color`, `model` | `{ persona }`. Writes to the assistant file's header and leaves the rest of the file as it was. With a project window active, the `voice` is kept for that project instead ([ADR-0044](decisions/adr-0044-project-voices.md)) |
| `POST /api/assistant/window-assistant` | `{ folders, sessionId }`: the window's front folders, and the Claude Code session of its active terminal (`null` without one) | `{ assistant }`: that window's assistant. Brings the runtime of the first folder to the front (the projects folder without folders) and hands it the microphone, recording `assistant.front_window_changed` with `{ folder }` ([ADR-0046](decisions/adr-0046-one-assistant-per-window.md)). A change of front also moves the compact native window to the display under the pointer ([ADR-0057](decisions/adr-0057-where-the-compact-widget-shows-and-hides.md)). With a `sessionId` still running in VS Code, that session becomes the project conversation of the folder; otherwise the folder follows its live conversation. The voice of each window's project is recorded in `assistant.project_voice_changed` with `{ projectVoice, folder }` ([ADR-0044](decisions/adr-0044-project-voices.md)) |
| `POST /api/assistant/window-face` | `WindowFaceBody`: `{ folder }`: the folder of a window that is not in front | `{ face }`: the face of that folder, or `null`. Creates the runtime of that folder when it has none, without the front or the microphone, and follows the live conversation of the folder ([ADR-0043](decisions/adr-0043-keep-the-session-last-used.md)). Records `assistant.status_changed` and `assistant.project_voice_changed` with `{ folder }`, never `assistant.front_window_changed` ([ADR-0046](decisions/adr-0046-one-assistant-per-window.md)) |
| `POST /api/assistant/announce` | `{ text }` | 204. Speaks the text in the assistant's voice, and the face shows "Falando" ("Speaking"). 409 with `voice_off` or `unavailable`. A closed microphone does not stop it |
| `POST /api/assistant/window` | `WindowBody`: `{ visible }` | `{ status }`. Shows or hides the face's native window. Showing one already shown brings it to the person. `status.window.seen` says whether the person can see it (not minimized, not on another Space, not covered). The service keeps whether it was shown in `assistant-window.json` and shows it again when the helper starts. 409 with `error: 'unavailable'` without the Mac helper |
| `GET /api/assistant/items` | — | `{ items }`: the gate items, with state, summary, content and deadlines. Only in `native` mode |
| `POST /api/assistant/items/:itemId/shown` | — | 204. The face showed the item. The click now counts. 404 for an item that does not exist. In simulated mode, a scripted version records `assistant.gate.shown` |
| `POST /api/assistant/items/:itemId/answer` | `ItemAnswerBody`: `{ decision }`, `approve` or `deny` | `{ refusal, approved, denied }`. The click decides the item through the gate. When approved, the service tells the brain, which calls again. In simulated mode, the scripted version records `assistant.gate.decided` |
| `GET /api/assistant/open-in-claude-code` | — | `{ handOver }`: `{ terminalId, sessionId }` with the conversation open in the terminal, or `null` |
| `POST /api/assistant/open-in-claude-code` | — | `HandOver`: `{ terminalId, sessionId }`. Releases the conversation and opens a terminal (`purpose: assistant_conversation`) with `claude --resume` in the assistant home. 400 with no conversation or with it already open |
| `POST /api/assistant/take-back` | — | `{ takenBack }`. The service takes back the conversation that was in the terminal |
| `POST /api/assistant/commands/:commandId/claim` | `{ windowId }` | 204 for the first window. 409 if another already claimed it or the command ended |
| `POST /api/assistant/commands/:commandId/result` | `{ windowId, ok, message }` | 204. 409 if the window is not the one that claimed the command. In simulated mode, both channel routes have a scripted version, with 404 for a command or window it does not know |
| `POST /mcp/assistant` | MCP JSON-RPC: `initialize`, `ping`, `tools/list`, `tools/call` | The server of the assistant's tools, for a Claude Code in a terminal. Outside `/api`: it requires `authorization: Bearer <segredo de assistant-tools.secret>` and rejects requests with `Origin`. Every call goes through the gate |

## The terminal

The service runs no process. The screen requests the opening at `POST /api/terminals` and receives the id. The one that
opens the terminal, the VS Code extension, fetches the command by that id at `GET /api/terminals/:terminalId`, runs it
in the given folder and, at the end, says how it ended at `POST /api/terminals/:terminalId/closed`. The login command
already carries the account folder (`CLAUDE_CONFIG_DIR='<pasta>' claude`); this machine's account signs in with
`claude`.

An opening nobody fetches within 30 seconds ends as `never_fetched`. When stopping, the service ends the ones still
waiting the same way. An opening already fetched stays open-ended until the extension reports, even after the service
restarts.

## The assistant

The service hosts the assistant's conversation (`packages/assistant-runtime`). The voice and the brain come in through
two ports: `VoicePipeline` and `Brain`. In simulated mode, both are scripted and are driven through
`POST /api/assistant/simulate` or `pnpm sim:assistant`. In `native` mode, the service turns on the real voice
(`packages/assistant-voice-pipeline`) at startup. While it turns on, the assistant is `unavailable` with the reason
`voice_starting`. If it does not turn on, the reason says what is missing: `helper_missing` (run `pnpm helper:build`),
`voice_environment_missing` or `models_missing` (run `pnpm voice:setup`) and `voice_start_failed` (see the service log).
A microphone that sends no sound leaves the assistant `unavailable` with `microphone_silent`, never listening: the voice
reports it through the port's `microphone_health` event. Without the brain, the reason is `no_brain`.

- **The call button** holds the voice's push-to-talk through the port's `talk` command. A quick press is a call tap:
  the runtime sends `cancel_hold`, and the voice drops the hold without closing it as a phrase. The helper's global
  shortcut holds the same way, without going through the service.
- **A hang-up** sends `follow_up` with `seconds: null` and `keepCapturedSpeech: true`. The voice closes a tap the person
  is speaking in with `ptt.close` instead of `ptt.cancel`, and opens no continuation for what is still being
  transcribed. The runtime takes an utterance after the hang-up only when its speech ended before it. Muting keeps
  dropping it.
- **The microphone is open only** while wake listening is on, a call is on, or a hold or a dictation lasts. A running
  turn alone does not open it. The runtime never sends `mute` to the voice: a closed microphone is `close_microphone`.
- **One runtime per window folder** ([ADR-0046](decisions/adr-0046-one-assistant-per-window.md)). Each folder a
  window told has its own runtime, turn and captions, recorded with `folder` in `assistant.status_changed` and
  `assistant.caption`, and kept in the view's `windows`. The view's `status` and `captions` show the folder in front.
  Only the runtime in front gets the microphone and what the voice hears; the others never listen. The speech of all
  runtimes goes through one queue: a runtime speaks only after the speech of another ends, in its own project's voice.
  A face opens with `?folder=` to show only its window.
- **The volume** (`speechVolume`, from 0 to 1) goes to the voice through the `volume` command. With the voice off
  (`voiceOn: false`) or the volume at 0, the assistant sends nothing to synthesize: the answer stays in the caption only.
- **The native window** opens the face at `/assistant?surface=widget`, with the token in the fragment. It starts out
  receiving clicks. The right button opens the menu: maximize, full screen, compact size, always on top, let clicks pass
  through and hide. Its state (`status.window`: available, visible, mode, full screen, size and whether clicks pass
  through) comes from the helper.

- **The settings** live in `settings.assistant` and change through `POST /api/settings` with `{ assistant: { … } }`,
  with only the fields that change. The list is in section 2 of `docs/assistant-plan.md`. With a project window
  active, a `voice` sent there is kept for that project, in `project-voices.json` of the data directory, and the rest
  goes to the settings ([ADR-0044](decisions/adr-0044-project-voices.md)).
- **The assistant file** is `<pasta dos projetos>/.claude/assistant.md`, or the `assistant.local.md` next to it, which
  applies first, or the one from `personaPath`. The header carries `name`, `wake`, `voice`, `color`, `model`,
  `conversation` (`pinned`, `latest`, `new` or a session id), `runs` (`service` or `terminal`) and the personality
  numbers. The text below is the personality. What the header says wins over the stored setting. The home (`home`) keeps
  the memory and the cards. The service reads it again on every
  utterance and when the file changes. An invalid header keeps the last valid one and records the problem in the event.
- **The sound level** comes out through `GET /api/assistant/levels`, a WebSocket separate from the event channel. Each
  message is a `LevelsFrame` (`{ input, output, inputBands?, outputBands?, at }`, from 0 to 1), at most one every 33 ms.
  The bands are the spectrum: 24 numbers (`LEVELS_BAND_COUNT`), from low to high, in mel from 80 Hz to 8 kHz. When absent
  or empty, the screen uses only `input` and `output`. None of it goes to the event log. An embedded
  screen opens with `?ticket=`, the same ticket from `POST /api/events/ticket`.

## Terminal hook notices

`POST /hooks/observation` sits outside `/api`. It does not ask for the cookie: it asks for the hooks secret in the
`x-crowd-control-hook` header, rejects requests with `Origin` and always answers 204, with no body. What arrives there
only changes the state of the terminal sessions (ADR-0022). Three headers say where the hook comes from:

| Header | What it carries |
|---|---|
| `x-crowd-control-pid` | The `claude` process |
| `x-crowd-control-config-dir` | The `claude` config folder (`CLAUDE_CONFIG_DIR`). Without it, this machine's folder |
| `x-crowd-control-term-program` | The terminal program (`TERM_PROGRAM`), such as `vscode` |

A hook from a folder that is not a project also becomes a session, with no project.

The loop and diagnosis routes answer `available: false` when the project does not have the matching skill. If the skill
fails or answers in another format, the route returns 502 and the screen shows the error. It never shows old data as if
it were new.

## Events

`GET /api/events?after=<id>` opens a WebSocket. Each message is an `EventEnvelope` in JSON. The service first sends the
events recorded after `after`, and continues with the new ones. Whoever does not have the cookie, such as a screen
embedded in VS Code, opens with `&ticket=<bilhete>`, from `POST /api/events/ticket`. The ticket is valid once and expires
in 30 seconds.

| Event | What it records |
|---|---|
| `project.registered`, `project.removed` | A project was added or removed. Removal takes its pending items and terminal sessions with it |
| `workspace.settings_changed` | The whole settings, after the change |
| `account.saved`, `account.removed`, `accounts.ordered` | An account, its removal and the order of preference |
| `account.usage_read` | An account's usage windows, as Claude Code's `/usage` shows them |
| `pendings.changed` | The whole list of what needs the person's action in a project |
| `waiting.dismissed`, `waiting.restored` | An item the person marked as resolved, with the signature of that moment, and its return |
| `loop.finished` | A loop that ended, per project: the title, the count, the dates and the report link |
| `loop.changed` | A loop's ledger changed on disk: the project and the loop name. The service watches each project's `.claude/loops` folder, waits 300 ms for the writes to settle and checks the project's loop pending items again |
| `terminal.opened`, `terminal.closed` | The terminal audit: what it was for, the command, the folder and how it ended |
| `setup.saved` | The setup wrote a key, the identity or a note: the name and the file, never the value |
| `terminal.session_seen`, `terminal.session_closed` | A terminal session, whole, and its exit |
| `terminal.account_changed` | The extension reopened a session on another account: from which, to which and why |
| `assistant.status_changed` | The assistant's whole state: `state` (`idle`, `listening`, `thinking`, `speaking`, `waiting`, `muted`, `handed_over`, `unavailable`), the reason, `muted` (nothing keeps the microphone open: wake listening off and no call; the runtime no longer sends the `muted` state), whether the microphone is open, who else uses it, whether it is outside hours, whether the voice is lowered, the talk button mode, the dictation session (`dictatingFor`), the terminal of the open conversation (`handedOverTo`), whether the assistant's own turn runs here (`rootTurnRunning`) and the native window (`window`) |
| `assistant.dictation_heard` | The sentence dictated to a session: `{ sessionId, utteranceId, text }`. The extension pastes the text into its terminal, without Enter |
| `assistant.caption` | One caption line, new or updated by id: who spoke, the text, how many characters came out as voice, whether the voice was cut and how it ended (`open`, `done`, `failed`, `canceled`) |
| `assistant.persona_loaded` | The persona read: the path, the valid numbers and the problem with the current file |
| `assistant.gate.*` | The gate: `proposed` (the whole item), `shown`, `read_out`, `decided`, `unclear`, `executed`, `refused`, `handed_off` and `expired` |
| `assistant.conversation_started` | The id of the assistant's conversation, stored in Claude Code |
| `assistant.handed_over`, `assistant.taken_back` | The conversation was opened in a terminal, and came back to the service: `session_ended`, `terminal_closed` or `asked` |
| `assistant.asked_you` | The assistant asks the person for something only they can do |
| `assistant.secret_files_changed` | An old record of which projects let the assistant read the secret files. Today this lives in the `secretFiles` setting; the service carries the last event into the setting once (ADR-0038) |
| `assistant.command_requested`, `assistant.command_claimed`, `assistant.command_finished` | The command channel: the command (`type_into_session`, `focus_terminal` or `open_session` with `projectId`, `directory`, `request` and `accountId`) with the deadline, the window that claimed it, and the end (`done`, `failed` or `expired`) |

A database written by an earlier version opens the same way. An event of a type this version does not know is skipped
on read, and a field that no longer exists is ignored.

The panel and the service apply each event with `applyToWorkspace`, from `packages/core`.

## What comes in `GET /api/workspace`

- **`settings`:** `assistant` (the assistant settings), `alertsEnabled` (whether alerts play), `sourceWatchMinutes` (how often the sources
  are read; 10 by default, 0 turns it off), `accountSwitching` (`automatic` and `sessionThreshold`, the 5-hour session
  mark), `skillsPython` (the skills' Python) and `projectsFolder` (where the folder browser starts). The last two
  only change through the machine routes.
- **`projects`:** the registered projects, by id.
- **`accounts` and `accountOrder`:** the accounts and the order of preference. This machine's account comes first until
  the person changes it. `accountInUse`, from `packages/core`, says which account applies now: the first in the order
  with headroom.
- **`limits`:** the windows of the last reading, per account. `five_hour` is the 5-hour session, `seven_day`
  the week, and `model:<nome>` a model's window. The service reads them at startup, every 5 minutes and on
  `POST /api/accounts/:accountId/check`. A reading replaces the one before whole: a window it no longer has stops
  counting. When another person signs in to the same folder (another e-mail or organization), the readings of the
  one before go away with them.
- **`pendings`:** per project, what needs the person's action: review requested, open thread, change requested, failed
  pipeline, conflict, review ready to merge, rejected card, card behind the code, loop paused with a question, loop
  that ended and source down. The watcher checks loops every minute and sources every `sourceWatchMinutes`.
  A loop that ended less than 10 minutes ago is recorded in `loop.finished` and stays on the list while it remains
  done.
- **`dismissed`:** the items the person marked as resolved, with the signature. If the item changes, it comes back on
  its own.
- **`assistant`:** the assistant's view, built from the `assistant.*` events: the state, the last 30 captions, the
  persona and the items waiting for authorization. A database from before the assistant reads with the initial view.
- **`terminals`:** the terminal sessions, by id. The id is the Claude Code session's, the one `claude --resume` takes.
  Each one carries the state (`working`, `waiting`, `idle`, `failed`, `unknown`), the title, the project (`projectId`,
  `null` for a folder outside the projects), the folder `claude` runs in (`directory`), the subagents, the wait
  (`waiting`, with the type, the tool, the text and the options) and the last activity. It also carries, when the hook
  says so: `pid`, the `claude` process; `configDirectory`, the config folder (`null` for this machine's); `accountId`,
  that folder's account (`null` for a folder that belongs to no account); `termProgram`, the terminal program; and
  `accountChange`, the last account switch the extension made, with the reason and the time. Removing a project leaves
  its sessions with no project.

Each new pending item plays the system alert once, and so does a terminal session that waits 10 seconds
([ADR-0015](decisions/adr-0015-alerts-that-call-the-person.md)). When no account has headroom for a project with an open
session, the alert plays once, and only plays again after that stopped being true. With `alertsEnabled`
off, nothing plays.

## The account of terminal sessions

The rules live in pure functions in `packages/core`, which the extension and the service use
([ADR-0018](decisions/adr-0018-several-accounts-and-automatic-switching.md), item 8 of ADR-0029):

| Function | Says |
|---|---|
| `leaveReasonOf(limits, { now, policy })` | Why to leave an account: `session_near_limit` (5-hour session at the mark), `weekly_limit` (week reached), `usage_credits` (spending usage credits) or `limit_reached` (another limit reached). `null` when the account has headroom. A limit with no reset time holds the account for one hour |
| `accountForProject(state, { projectId, now })` | The account that applies to a project: the first in the order that is on, may work on the project and has headroom. For `projectId: null`, only an account that applies to any project. `null` when none has headroom |
| `accountMoveFor(state, { session, now })` | Whether the session leaves the account: `{ fromAccountId, toAccountId, reason, when }`. `when` is `turn_end` while it works, waits for the person or has a subagent running, and `now` when it is ready, or when it failed with the account at the limit. `null` when the account still has headroom (the preferred account that came back only serves new terminals), with switching off, with no other account with headroom for the project, or with the session's account unknown |
| `everyAccountAtLimit(state, now)` | `{ projectIds, firstBackAt }` when no account has headroom for a project with an open session, with the time the first one comes back. `null` otherwise |

When a turn ends, the service reads the usage of that session's account, at most once per minute per account. The
reading every 5 minutes continues.

## Service configuration

| Variable | What for | Default |
|---|---|---|
| `CROWD_CONTROL_PORT` | The service port | 4317 |
| `CROWD_CONTROL_HOME` | The data folder: database, token and account folders | `~/.crowd-control` |
| `CROWD_CONTROL_ENGINE` | `claude-code`, or `scripted` for simulated mode: no network and no Agent SDK. Accounts answer with fake data | `claude-code` |
| `CROWD_CONTROL_SYSTEM_ALERTS` | `off` silences the system sound and notification | on |
| `CROWD_CONTROL_BROWSE_ROOT` | The folder where the folder browser starts | The user's folder |
| `CROWD_CONTROL_DEV_ORIGINS` | Extra accepted origins, for the screens in development mode | none |
| `CROWD_CONTROL_PYTHON` | The Python that runs the skills' scripts and the loop bridge (ADR-0017) | `python3` |
| `CROWD_CONTROL_SOURCE_WATCH` | `off` turns off the source watcher | on |
| `CROWD_CONTROL_ASSISTANT` | `scripted` for the scripted voice and brain, `native` for the real ones. Without them installed, the assistant is unavailable | Follows `CROWD_CONTROL_ENGINE`: `scripted` with the simulated engine, `native` otherwise |
| `CROWD_CONTROL_PERSONAL_SKILLS` | The personal skills folder | `~/.claude/skills` |
| `CLAUDE_CONFIG_DIR` | The Claude Code folder: the hooks' `settings.json` and the conversations | `~/.claude` |

The Python chosen in the machine setup wins over `CROWD_CONTROL_PYTHON`. The projects folder chosen there wins over
`CROWD_CONTROL_BROWSE_ROOT`.

While it runs, the service leaves `service.json` in the data folder, with the pid, the port and the time it started.
Whoever wants to use the running service checks this file to know whether it belongs to this installation.

## Sign-in

A screen embedded in a VS Code panel receives the token in the address fragment and sends it in
`Authorization: Bearer <token>`. Responses carry `Content-Security-Policy: frame-ancestors 'self' vscode-webview: vscode-file://vscode-app`:
the screens only open inside a VS Code panel or the service itself.

`GET /auth?token=<token>` writes the cookie and redirects to `/`. The token appears in the terminal when the service
starts and stays in the `token` file of the data folder, which only the owner can open.
