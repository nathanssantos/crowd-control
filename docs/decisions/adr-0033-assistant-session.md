# ADR-0033 — The assistant session: the exception to ADR-0029, item 1

- **Status:** accepted
- **Date:** 28/11/2026

## Context

The voice assistant (`docs/assistant-plan.md`) is a Claude Code session driven by the service. It listens, speaks and
acts. [ADR-0029](adr-0029-vscode-extension.md), item 1, says that nothing here drives Claude Code and that the Agent
SDK is only for reading the account and the usage. The assistant needs an exception to that rule.

The old panel's engine (`crowd-control-classic/packages/agent-runtime`) already drove sessions through the SDK, at
version 0.3.332. It is the base. Only what the assistant uses comes in here.

## Decision

1. **The exception applies only to the assistant.** Project sessions stay in the terminal, as today. The package
   `packages/assistant-brain` now imports the Agent SDK, next to `packages/account-probe`. No other package imports
   it. Lint and dependency-cruiser check this.
2. **One long session, with continuous input.** The service opens a `query` with a message queue and sends each turn
   through it. The session:
   - passes the text on as it arrives (`includePartialMessages`), and the whole message when it ends;
   - cuts the text into sentences as they close and hands each closed sentence to speech while the rest is still
     arriving (`kind: 'sentence'`). The cutter knows Portuguese punctuation, abbreviations, numbers such as "1.5" and
     lists read aloud. "cancela" ("cancel") drops what has not been handed over yet and the rest of that turn;
   - stops when the person says "cancela" (`interrupt`);
   - changes model without restarting (`setModel`);
   - applies a new persona on the next turn: it closes and reopens the same conversation (`resume`) with the new
     prompt.
3. **The account in use.** The session runs with the config folder of the account in use (`CLAUDE_CONFIG_DIR`, per
   [ADR-0018](adr-0018-several-accounts-and-automatic-switching.md)), without the variables of the session that started the
   service. The working folder is the assistant home: `<pasta dos projetos>/assistant`, a local git repository created
   on first use, with `CLAUDE.md`, `MEMORY.md`, `memory/` and `projects/` (plan, section 6.2). The module that creates
   the home is `apps/daemon/src/assistant-home.ts`, outside the folders of each part, so that all of them use it
   without a cycle. Nothing of the assistant goes into the `CLAUDE.md` of the projects folder.
4. **A closed list of tools.**
   - No built-in tool: `tools: []`, and every SDK built-in in `disallowedTools`. No shell, no file read or write, no
     subagent, no web search.
   - Nothing from disk: `settingSources: []`, `skills: []` and `strictMcpConfig: true`. Only the MCP servers the
     service passes come in.
   - Memory and settings are our own tools, which write only to the data folder.
   - Project work goes to the project's agent.
   - Every call goes through the gate of [ADR-0034](adr-0034-authorization-gate.md).
5. **The system prompt** is, in this order: the fixed rules, written in code; the SDK boundary marker
   (`SYSTEM_PROMPT_DYNAMIC_BOUNDARY`); the persona text, with the name; the persona's numeric settings. No security
   rule lives in the prompt.
6. **The project situation is pulled, never pushed.** It does not go into the turn. The brain calls `read_situation`
   when the person asks about the projects, the sessions or what waits for them. Only the service context goes into the
   turn (the card with the general rules, the memory index and the card index), on the first turn and again only when
   it changes. None of this goes into the system prompt. The turn always starts with a title, never with `/`: an
   utterance transcribed as "/clear" does not become a command.
   - In the first real conversation (28/11/2026, Sonnet), the assistant repeated one project's state at every utterance.
     What kept that state alive was the situation on every turn, not the card: the speech never mentioned that project, so
     the card did not come in, and its sentence ("nada mudou… cinco itens travados nos três loops", "nothing changed…
     five items stuck in the three loops") echoes the summary text and the loops' stuck-item counter. The record does
     not keep the prompt; this was deduced from the code and the utterances.
   - **The fixed rules say what it is:** a general assistant, which answers what was said, about anything, briefly, in
     the persona's voice. It does not tell the state of projects, sessions or loops unless asked, does not repeat what
     it already said in the conversation and, when it cannot do something, says so once and offers what it can do.
   - **It takes the initiative only for what is new and needs the person, once:** a session that started waiting, a
     loop that paused with a question, all accounts at the limit. The service decides this through the event channel,
     in a pure function (`notice-policy.ts`), and sends it as a `notice` in a service turn. What was already there when
     the conversation started is not announced. The same thing is not announced twice; a session that starts waiting
     again later is a new thing. The notice does not go out while the person speaks, nor in the middle of a turn: it
     waits for the "idle" or "waiting" state. When it goes out, it is built from the state of that moment, so a wait
     that ended in the meantime is not announced. A session's wait counts only after it lasts as long as a call waits
     (10 s): a question answered right away is announced to nobody.
   - **Size before the first word.** The first real conversation wrote 53,489 tokens to the cache, US$ 0.21. The parts
     I counted, in JSON characters: the assistant's 48 tools, 16,660 characters (about 5 thousand tokens); the fixed
     rules, 929; the default persona, 1,114. The rest, about 46 thousand tokens, is assumed: the 49 tools of the three
     connectors, plus what Claude Code adds on its own. The system prompt was already ours, not Claude Code's.
   - **The cut:**
     - tool search stays on (`tools: ['ToolSearch']` and `ENABLE_TOOL_SEARCH=true`, which is assumed);
     - only 14 everyday tools stay always loaded, marked with `alwaysLoad` (measured in the SDK's `tool()`);
     - the other 34 and the connector tools stay behind the search, and the gate declares `ToolSearch` as free;
     - the descriptions got short.
     - Result: the always-loaded tools add up to 4,352 characters (about 1,200 tokens), and the list of names behind the
       search, 953.
     - Measured on 28/11/2026, with the real session: 6,840 tokens before the first word (it was 53,489), and
       US$ 0.028 on the first turn.
     - Target: under 15 thousand tokens. The real measurement comes from `pnpm proof:assistant-brain`, which now prints
       the context per part and per server, with the search on or off. What cannot be cut from here is what Claude
       Code adds by itself and the MCP servers' instructions.
   - **The session is born warm.** The service opens the session at startup, with the persona and the model from the
     settings, without sending a turn. In the real conversation, the first turn took 16.2 s to the first sentence, but
     the API call took 1 s: the roughly 15 s were the process starting and the MCP servers connecting. Warming up
     spends no tokens. It costs an idle Claude Code process in memory (not measured). The first turn still writes the
     prefix cache: with about 5 thousand tokens, some 2 US cents.
7. **The connectors come in one by one, through the account.** With `settingSources: []` and `strictMcpConfig`, the
   session sees no connector at all (measured). The path is this:
   - the service opens, without a turn, a session with the account's settings (`settingSources: ['user']`) and reads
     the servers through `mcpServerStatus()`. This does not call the model (`listAccountMcpServers`);
   - **the person's hooks do not run in that session.** With `settingSources: ['user']`, the hooks in their settings
     and in the plugins enabled there (`SessionStart`, for example) would run on open. SDK 0.3.332 accepts
     `settings: { disableAllHooks: true }` in the flags layer, the highest-priority one among the user's: it turns off
     the hooks from settings files and plugins, and the status line. Hooks managed by the machine's administrator stay:
     the SDK keeps those by design. The listing passes this option, and a test checks it;
   - for each connected claude.ai connector (`scope: 'claudeai'`), the SDK returns the config
     `{ type: 'claudeai-proxy', url, id }`;
   - the service passes to the assistant session only the allowed connectors, one by one, in `mcpServers`
     (`allowedConnectors`). The rest of the person's config stays out;
   - Claude in Chrome comes in through the `--chrome` argument (`chrome: true`), which turns on the built-in server
     (measured);
   - the `claudeai-proxy` type is not in the list of types accepted in `mcpServers` in SDK 0.3.332, but the SDK's own
     documentation says it can be passed there, and it connects (measured);
   - when the session opens, the brain reads each connector's tools, with each one's marks (`readOnly`,
     `destructive`, `openWorld`), through `mcpServerStatus()`, and hands them to the gate. Before that, no connector
     tool passes. The class comes from these marks ([ADR-0034](adr-0034-authorization-gate.md)), never from what
     comes in the call.
8. **The person's own MCP servers come in like the connectors:** one by one, through a list, with each tool through
   the gate.
   - The service reads the account's servers, without a turn, and takes the ones in the user scope that are connected
     and allowed. Each one comes in with its own config.
   - **The config comes from the account file when it is the same server.** figma connected in the person's session
     and showed up as `figma:failed` in the proof. The suspicion is that the config returned by `mcpServerStatus()`
     does not carry everything (the `env`, the headers or the arguments the person saved), and the server starts
     without the key. The service now reads `mcpServers` from the account file (`.claude.json` in the account folder,
     or in the person's home without one). When the server with the same name has the same type and the same command
     or address, the file's definition comes in. Otherwise, the status one comes in. The `env` and header values go
     into the secret mask. The proof prints the shape of the three configs (status, file and the one passed), with only
     the key names, never the values. The proof still has to run to confirm the cause.
   - The `allowedMcpServers` setting is `null` by default, and then all connected ones come in, because the person
     expects the assistant to reach what their Claude Code reaches. Turning a server off is free; turning one on asks
     for approval.
   - The class comes from the server's marks and from a per-server table
     ([ADR-0034](adr-0034-authorization-gate.md)). Playwright and figma have theirs.
   - **Claude in Chrome comes in with the `claudeInChrome` setting,** on by default (`--chrome`). The fixed rules tell
     the brain to use the person's Chrome for what needs their logins, and Playwright for what must run isolated. The
     assistant's own `browser_navigate` points to the real browser when there is one. Without any, it uses the Mac's
     default browser, through the helper.
   - All of this stays behind tool search, with only the 14 everyday tools always loaded.
   - **What stays out of the service session:** the person's hooks, skills and `CLAUDE.md`. A hook runs outside the
     gate, and project work goes to the project's agent. Opened in Claude Code, the conversation loads everything of
     the person, as before.
9. **An account switch restarts the session.** The connectors follow the account, and the account can switch per
   [ADR-0018](adr-0018-several-accounts-and-automatic-switching.md). On the switch, the service reads the new account's
   connectors and calls `changeAccount`. On the next turn, the session reopens the same conversation (`resume`) in the
   new account's folder, with the new list of servers.
10. **The project situation, when asked for,** comes from two pure functions: the whole board, short (five projects and
   ten sessions fit in under 40 lines), and only what changed since the previous turn. Session title, agent question,
   loop title and account name go in quotes, escaped on a single line, as data. The text warns that what is in quotes
   is outside data.
11. **The gate's judge and relay check** are single-turn calls, with no tool, no MCP server and no saved conversation.
   Each sees only what it needs: the items and the person's words, or the utterance and the request.
12. **The assistant's tools live in the service**, in a server that answers in two ways:
    - in-process, for the service session. There the `PreToolUse` hook has already passed the call through the gate,
      and the server only executes;
    - over HTTP, at `/mcp/assistant`, for a Claude Code running in a terminal. There the server itself passes each call
      through the gate before executing. The secret goes in a header, read from an MCP config file with 0600
      permission, never on the command line. The path stays outside `/api`, refuses browser requests (with `Origin`)
      and has its own secret, separate from the panel token.
    - A tool with no executor yet (apps and windows, browser, Slack, Teams, memory) answers "ainda não está
      disponível" ("not available yet") through the same path. The new executor goes in a single file.
13. **A request to an agent and an answer to a question go through a command channel.** The service publishes
    `assistant.command_requested` on the event channel, with a 15 s deadline. The VS Code window that owns the
    session's terminal claims the command (the first one wins, as in [ADR-0030](adr-0030-which-window-notifies-and-acts.md)),
    types and answers. With no owning window, the command expires and the assistant says why. The request goes out
    only with the session idle, waiting for a request; the answer, only with the session showing a question.
14. **The conversation is a normal Claude Code conversation and opens in a terminal** (plan, section 6.1). It is saved
    (`persistSession`), with the home as working folder, and the id is in the `assistant.conversation_started` event.
    "Abrir no Claude Code" ("Open in Claude Code") releases the conversation (the service session closes) and opens a
    terminal, with the command built in the service:
    `claude --resume <id> --name <nome> --append-system-prompt <persona> --mcp-config <arquivo>`, in the home and in
    the account in use. The options were read from `claude --help` of version 2.1.332. No `--strict-mcp-config`: in the
    terminal it is the normal Claude Code, with the person's servers. When that session ends (the observation hooks see
    the home session close), when the terminal closes or when the person asks, the service deletes the file and resumes
    the same conversation.
15. **Model and effort.** The session starts with the `effort` setting (`null` is the model's default) when the
    account's model list says the model accepts that level. The list comes from the session's own `supportedModels()`,
    after the start, and stays in memory in the service; `GET /api/assistant/models` returns it, empty before the first
    session. Without the list, the effort waits for it and comes in right after. An effort change applies to the open
    session, without restarting, through SDK 0.3.332's `applyFlagSettings({ effortLevel })`, as `setModel` does for the
    model. A level the model does not accept is not sent: the model's default applies, and a warning goes to the log
    (`assistant.warning`). The published status carries the model and the effort.

## Consequences

- The person's personal skills and `CLAUDE.md` do not come into the session. The plan expected the personal skills.
  They stay out because the assistant does not have the skill tool, and a skill can run shell when it loads.
- On-demand tool search (plan, section 6) is not on. It comes in when the list grows, declared in the gate like the
  others.
- Whether the claude.ai connectors and Claude in Chrome show up with this config is what the measurement says.
- A session open all day spends the account's limit. Phase T2 measures how much.
- **In the terminal, it can do more than in the service session:** Claude Code's built-in tools (shell, file read and
  write, web) and the person's servers run under Claude Code's own permission prompts, with the person at the
  keyboard. Only the assistant's tools keep going through the gate. The person is the one who opens the terminal and
  who answers each prompt.
- Voice with the conversation in the terminal does not exist yet. It needs: a new command on the channel (typing the
  utterance into the home terminal), speech at the end of the turn, read from the session transcript or from the
  end-of-turn hook, and the face's "ouvindo" ("listening") pointing to that terminal.
- With `--system-prompt-snapshot` on by default, Claude Code may reuse the prompt saved in the conversation when it
  resumes, and then the appended persona changes nothing. This was not measured.

## What was proven and what is missing

| Point | Status |
|---|---|
| The session config, the prompt, the turn, the text, the cancellation and the persona switch | Tests against a fake transport |
| Every tool call reaches the gate through the hook, and is denied when the gate does not allow it | Tests, with the real gate |
| No MCP server in the assistant session. With the person's settings: `playwright` and `figma` (user scope) and the account's claude.ai connectors, no Slack in this account. With `--chrome`, `claude-in-chrome` connects | Measured on 28/11/2026, Opus, account in use |
| A short turn: first text at 2152 ms, in a single chunk, 937 cache-write tokens, 9 output, US$ 0.0077 | Measured on 28/11/2026. A two-word answer does not show whether the text arrives in pieces |
| The connectors passed one by one (`claudeai-proxy`) connect in the assistant session: `claude.ai Claude Docs` (9 tools), `claude.ai Gmail` (31) and `claude.ai Google Calendar` (9). The marks arrive: `readOnly` on reads, `openWorld` on Gmail send, reply and forward, `destructive` on delete, trash, spam and remove label, and nothing on create and update | Measured on 28/11/2026 |
| `claude-in-chrome` connects with `--chrome` and lists 20 tools, the same as the gate's table | Measured on 28/11/2026 |
| The text arrives in pieces, in a three-sentence answer. Opus (`claude-opus-5-5`): first text at 2783 ms, 26 chunks up to 4028 ms, 248 output tokens, 974 cache-write, US$ 0.0129. Sonnet (`claude-sonnet-5-5`): first text at 1124 ms, 20 chunks up to 1898 ms, 130 output tokens, US$ 0.0052 | Measured on 28/11/2026, SDK 0.3.332. The old panel's measurement ("whole at the end", 25/11/2026) no longer holds |
| The HTTP tool server, the command channel, opening in the terminal and resuming | Tests with fake executors and terminal. No real `claude` |
| The first sentence can go to speech as soon as it closes: with Sonnet, around 1.1 s after the request; with Opus, around 2.8 s, plus the time to close the sentence | Assumed from the numbers above. Still to be measured with real speech |

## The conversation open in the terminal, in sync with the voice (28/11/2026)

With the conversation open in Claude Code, the terminal leads and the voice attaches to it:

- **You speak:** the utterance is typed into the terminal (`type_into_terminal` command). Each text block of the main
  conversation that enters the transcript after the request is spoken once, shortened for voice: the first paragraph,
  around 400 characters, without code, table or link address, and "O resto está na tela." ("The rest is on the
  screen.") when something was left out. Tools, reasoning and subagents are never spoken. `Stop` ends the turn.
- **You type in the terminal:** the turn starts without the runtime asking. The face shows what was typed, thinks and
  speaks. A typed turn does not open the microphone's conversation window.
- **The service context** (cards, memory, what the gate decided) goes along with the request, through the
  `additionalContext` of the `UserPromptSubmit` hook. The terminal opens with its own hooks (`--settings`), synchronous
  for the request, without depending on the person's observation hooks. A service notice with no request from the
  person is typed into the terminal, marked with `[Aviso do serviço]`.
- **"Para"** ("Stop") silences the voice and sends Escape to the terminal (`interrupt_terminal` command).
- **Claude Code's own tools** in the terminal follow Claude Code's permission mode, with the person at the keyboard.
  The assistant's tools keep going through the gate.

### Model, effort and mode: a single value

- **The terminal opens with what the face has:** `--model` and, when there is one, `--effort`. Both apply only to that
  session.
- **Terminal → face:** effort and mode come from the hook (`effort`, `permission_mode`), and the model comes from each
  message of the main conversation in the transcript. The service writes the setting only on a real change, and the
  terminal's mode shows in the status (`terminalPermissionMode`) while the conversation is open there.
- **Face → terminal:** `/model <nome>` and `/effort <nível>` typed in the terminal save the value as the person's
  default for all sessions, and the choice for this session only exists only in the picker, by key. So a change on the
  face closes the terminal when it is idle and opens it again, with `--resume` and the new values. The last change wins,
  from either side.
- **Claude Code's mode does not change from outside with a session open.** Only Claude Code's own key changes it, and
  no hook reports the switch right away: the status shows the mode the next hook reports.

## Rejected alternatives

- **Claude Code's prompt and tools (`preset: claude_code`).** They bring shell, file writing and a long programming
  prompt. With a shell, any gate rule would be bypassed by a command.
- **Calling the messages API with a key.** It would be a credential outside the official login, against ADR-0007 and
  ADR-0018.
- **A new session for every utterance.** It loses the context and the cache, and every utterance would pay for the
  start of the conversation again.
