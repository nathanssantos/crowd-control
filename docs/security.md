# Security

Crowd Control starts agents that read code, edit files and run commands. Its local service is, in practice, a remote
control for the machine. That is why security comes in the first phase, not at the end.

## What can go wrong

| Threat | Example |
|---|---|
| Any web page calls the local service | A site open in another tab sends a request to `localhost` and starts an agent |
| Outside content becomes an instruction | A Teams message or a card description says "ignore the rules and run such-and-such command" |
| A secret leaks | A token appears in the event log, in a log file or in the conversation with the agent |
| Agent with too much permission | A session starts in no-permission mode and deletes or publishes something |
| The observation notice is forged | A local process sends fake events to the attention box |
| Outside content runs on the screen | A comment with HTML runs a script in the panel |
| Compromised dependency | A front-end or service package brings malicious code |

## Controls

### The local service

- It listens only on `127.0.0.1`. Never on every interface.
- Every request asks for the installation token, kept in an `HttpOnly` and `SameSite=Strict` cookie. The token is born
  at installation, and the command that opens the panel makes the first access.
- A screen embedded in VS Code does not have the cookie. It receives the token in the address fragment, which goes
  neither to the server nor to the history, and sends it in the `Authorization: Bearer <token>` header. The header is
  worth the same as the cookie, and nothing more: the `Host` and `Origin` checks stay the same.
- The event channel is a WebSocket, and the browser does not allow setting a header on it. The screen first asks for a
  ticket at `POST /api/events/ticket`, authenticated. The ticket opens the channel only once and expires in 30 seconds.
  It opens no other route.
- Responses can only be shown inside a VS Code panel or the service itself:
  `Content-Security-Policy: frame-ancestors 'self' vscode-webview: vscode-file://vscode-app`. Another site cannot frame the screens. `vscode-file://vscode-app` is the VS Code window, the outermost one: the rule checks every ancestor, and without it the panel does not show the screen.
- The service checks the `Host` and `Origin` headers against a closed list. This blocks the attack in which an outside
  domain starts pointing to `127.0.0.1`.
- There is no open CORS. The real-time event channel goes through the same checks.
- The screen removes the token from the fragment as soon as it reads it: it replaces the address with one without a
  fragment and keeps the token only in memory. The token never goes in the query (`?`), which would reach the server
  and the logs. Opened in a browser, without a fragment, the screen keeps using the cookie.
- The VS Code panel only frames the service's origin (`frame-src`) and only runs its script, with a new `nonce` each
  time. It forwards to the extension only a message that comes from the service's origin. The extension checks the
  origin, the message type and the shape of the id again, and rejects the rest.
- The terminal is born in the service and runs in VS Code. The screen requests the terminal by purpose (sign in to an
  account, fix a diagnosis item), never by a command. The screen's message carries only the opening id. The extension
  fetches the command and the folder from the service (`GET /api/terminals/:id`, valid once, within 30 seconds after the
  opening), runs that command in a VS Code terminal and tells the service how it ended. A command that did not come from
  the service never runs ([ADR-0024](decisions/adr-0024-embedded-terminal.md), a rule kept by
  [ADR-0029](decisions/adr-0029-vscode-extension.md)).

### The app shell

- The window has context isolation, a sandbox and no Node access. It only loads the service on `127.0.0.1`.
- The token goes in an `HttpOnly` cookie of the window, never in the address.
- The shell only hands the token to the service it started, or to one that proves to be the panel through
  `service.json`.
- An outside link opens in the system browser. Navigating away is refused ([ADR-0026](decisions/adr-0026-electron-shell.md)).

### Observation hooks

- The address that receives the hooks is separate from the command API.
- It only accepts observation events. No event received there starts an agent, approves a permission or answers a
  question.
- Each call carries its own secret in the header, different from the panel token. The secret lives in a panel file,
  readable only by the owner, and never in `settings.json`. A request that comes from a browser is rejected.
- The hook command does not go through a proxy and never fails: with the panel closed, the terminal works the same.
- The service's account reading, which opens Claude Code through the Agent SDK, sends no notice.
- A session from any folder is kept, and one from outside the projects has no project. Title, question and command go
  through the filter that masks passwords and tokens.
- The hook also sends the `claude` config folder (`CLAUDE_CONFIG_DIR`) and the terminal program (`TERM_PROGRAM`). It is
  a path and a name, never a credential.
- The installation shows the file and the exact text first, writes only on click, merges with the person's hooks, keeps
  a copy and can undo (ADR-0022).

### Secrets

- A connector token lives in the operating system's keychain.
- A project key lives where the skills already read it: the project's environment file, outside git.
- A secret never goes into the database, the event log or a log file.
- A secret field goes from the screen straight to the local service. The agent receives only the key name.
- The service writes the key only to the file the skill names, with 0600, and only if git ignores that file
  ([ADR-0025](decisions/adr-0025-secret-and-setup-writes.md)). A test looks for the value everywhere else.
- The event log goes through a filter that masks known values and common token formats.

### Agent permissions

- The session inherits the project's permission rules. Crowd Control loosens none of them.
- Each project declares a policy in `.claude/crowd-control.json`: the initial mode and the deny rules that always apply.
  The rules go to the engine as denials, in every mode (ADR-0028, `escritorio.md`).
- No-permission mode does not appear on the screen by default. Turning it on is a per-project decision, with a warning.
- The permission card shows the exact command or file, and marks when the action leaves the machine or cannot be undone.
- "Aprovar sempre" ("Always approve") creates a visible rule in a list, which can be undone.
- Every approval and every refusal goes into the audit history: what was asked, the answer and the time.
- In automatic mode, what the classifier denies becomes an authorization request. The approval applies to that action,
  once. What a project deny rule blocked has no approval (ADR-0013).

### Outside content is data

- Text that comes from a board, a review or a chat is shown as text. The panel does not interpret outside HTML.
- A pending item's link opens in the browser, outside VS Code and outside the screens.
- Nothing that comes from outside starts an agent, answers a question or approves a permission. Nothing here drives
  Claude Code ([ADR-0029](decisions/adr-0029-vscode-extension.md)).
- An automated routine does not accept text written by third parties as a trigger.

### System alerts

- The service calls the system notification command with the text as a separate argument. No text from a project, an
  agent or outside goes into the script.
- The notification carries only the project name and the request type. The command and the question stay in the panel.

### Data on disk

- The database and the event log live in a user folder, accessible only to that user.
- The event log has snippets of code and conversation. It does not leave the machine.
- Chat messages belong to other people. The panel keeps the minimum (who, when, a snippet) and for a short time.
- A request attachment, such as a screenshot, can carry third parties' names and photos. It stays in a local folder, per
  request, with a deadline. It goes to no task source.
- An image pasted on the assistant's face stays in `pasted-images` in the data folder, readable only by the owner. Its
  path or its bytes go only to Claude Code or to the model, with the request. It is deleted when removed, 30 minutes
  after the request is sent, and when the service starts or stops. No log or event carries it
  ([ADR-0054](decisions/adr-0054-an-image-pasted-on-the-face-goes-with-the-next-request.md)).
- Each project's last task collection is kept in the data folder: key, title, column and link of each card, and the
  open reviews. It lets the screen open without waiting for a new collection. The last delivery measurement is kept the
  same way. A card's description is not kept: it is read from the board when its page opens.
- There is a configurable retention period, and a button to delete everything for a project.

### Claude accounts

- The panel keeps the path of each account's folder, never a credential. Each account's login is done by the person, in
  Claude Code, and stays where Claude Code keeps it (ADR-0018).
- An account's folder is accessible only to the owner. It receives links to the person's skills, rules and
  conversations. Another account's login is never copied.
- An account's e-mail appears masked, and that is how it is stored.
- Removing an account deletes only the folder the panel created for it.
- Each account has the list of projects it may work on. It is the control that keeps a project's code from going
  through an account that should not see it.

### File delivered by an agent

- The panel only serves a file an agent delivered through the delivery tool. The address carries the call identifier,
  never a path (ADR-0019).
- A page or a drawing written by the agent opens isolated: without running scripts and without reaching the panel API.
- The panel's data folder and the user's key folders are never served.

### Skill scripts

- The service runs the project's skill scripts to read data: the task collection, the diagnosis and the loop ledger.
  They are the same scripts the agent runs in the terminal, in the same project's folder.
- The call is direct, without a shell, with a time limit. A loop name coming from the screen is checked before it
  becomes an argument.
- The service runs the scripts to read. Writes are few, and each one only happens when the person clicks:
  - **in a loop's ledger,** which is a local project file: mark an item or the loop as done, reopen, drop, pause,
    resume, change the mode. It goes through the skill's code, and the panel refuses when the loop is running;
  - **in the delivery record,** also local: the measurement writes the stage it read and runs `git fetch`;
  - **on the board: move a card.** It leaves the machine. It goes through the skill's provider, with a confirmation that
    names the card, where it leaves from and where it goes (ADR-0020). Each change goes into the event log;
  - **in worktrees: clean up the ones already merged.** It runs the queue skill's `prune_worktrees.py`. The list of what
    goes appears first, and removal only happens after a confirmation that lists each folder. If the list changed since
    then, nothing is removed.

  - **in time tracking: log hours.** It leaves the machine and carries the person's name. It goes through the skill's
    `log_time.py`, through a bridge. First, the panel runs the script's dry run and shows what is already logged. The
    service only logs with the id of that check, with the same data, once and within 15 minutes. The window states the
    card and the value
    (ADR-0027). Each entry goes into the event log.
  - **in time tracking: delete an entry.** It leaves the machine and leaves a trace on the card. It goes through the same
    script and the same bridge. First, the panel runs the `delete` dry run, which refuses an entry from another card.
    The service only deletes with the id of that check, for the same entry, once and within 15 minutes. The window
    states the date, the hours and the description. Each deletion goes into the event log.

  The rest of what leaves the machine, such as opening a review, is still a request to an agent, with its permissions.
- The hours bridge reads the time tracker key through the skill and removes its value from every response, including
  error messages. A test makes the script return the key in an error and looks for the value in the response and in the
  events. The bridge writes no Python cache to the skill folder.
- The board key is read by the skill, inside the bridge. The bridge removes its value from every response, including
  error messages. A test looks for the value in every response, in the events and in the panel files.
- A card key coming from the screen is checked before it becomes an argument: letters, digits, dot, hyphen and
  underscore. It never becomes another board API address.
- The diagnosis returns the key names, never the value.
- The source watcher runs the collection on its own, from time to time, with the keys the skill already uses. It only
  reads. The interval is a setting and it can be turned off.
- A pending item that comes from a source never starts an agent. It offers the button to ask an agent, and the person is
  the one who clicks.

### The triage session

- "Descobrir o destino" ("Find the destination") runs a Claude Code session with only `Read`, `Glob` and `Grep`. Shell,
  writing, web search, subagents and skills are left off the list, and a permission rule denies any other tool.
- The session does not load the user's or the project's configuration: no hooks, no MCP servers, no outside permission
  rules. It runs in an empty folder of the panel data and only reads inside the registered projects.
- The request's text and images go in as material, in their own markup. The session's instruction says nothing in
  there is an order. In the proof with the real engine, a request that asked to write a file wrote nothing.
- The answer is a JSON checked against a schema. A project the panel does not know is never suggested. The suggestion
  only changes the window's project when the person clicks, and nothing is sent on its own.
- The triage event keeps the suggested project, the cost and the duration. The request text does not go into it.

### Dependencies

- Locked versions, with the agent SDK pinned.
- Dependency audit in continuous integration.
- The front end loads no outside script at runtime.

## When there is a team mode

The rule is already written: **no shared server commands an agent on someone's machine.** If a team server exists, each
panel sends it only the summary the person agreed to share. The reverse path, for commands, does not exist. Changing
this needs its own recorded decision.
