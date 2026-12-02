# Research

Survey done on 25/11/2026. Each fact has its source. What was not confirmed in a primary source is marked
**not confirmed** and needs checking before it becomes a decision.

The survey dates from the time of the panel that drove Claude Code from a screen. Since
[ADR-0029](decisions/adr-0029-vscode-extension.md), nothing here drives Claude Code. Sections 1 and 2 stay as the
record of what led to the earlier decision. Still valid: authentication and plan, the source APIs and the technical base.

## 1. What already exists to drive Claude Code from a screen

| Tool | License and base | How it talks to Claude Code | Worktree per task | Task board | Outside sources | Status |
|---|---|---|---|---|---|---|
| vibe-kanban | Apache-2.0; Rust server and web screen | Starts the CLI with JSON input and output and its own protocol for approvals | Yes | Yes | Only GitHub reviews | The company shut down on 10/04/2026 and the hosted board went offline. It is still maintained by the community |
| opcode | AGPL-3.0; Tauri 2, React, Tailwind v4, SQLite | Starts the CLI in no-permission mode and reads the history files | No | No | None | Active |
| Conductor | License not stated (**not confirmed**); macOS only | Bundles its own Claude Code. Does not say whether it uses the SDK or the CLI | Yes | Not mentioned | Starts from a Linear or GitHub issue. Slack through MCP | Active |
| Nimbalyst (successor to Crystal) | MIT; Electron, React, SQLite, node-pty | Agent SDK | Yes | Session board. Tasks as files in the repository | None from outside | Active |
| claude-squad | AGPL-3.0; terminal interface on top of tmux | Runs `claude` inside a tmux session | Yes | No | Only `gh` | Active |
| Happy | MIT; mobile, web and desktop, with encrypted relay | Agent SDK | No | No | None | Active |
| claudecodeui | AGPL-3.0; React, Vite, Express, WebSocket, node-pty, SQLite | Agent SDK. Shares the configuration and sessions of `~/.claude` | Not mentioned | Only through a plugin | GitHub issues | Active |
| CUI | — | SDK | — | — | — | Archived on 20/03/2026 |
| Sculptor | MIT; Python and Electron | One Docker container per agent | Container instead | No | GitHub reviews | Research preview |

### What Anthropic already offers

- **Desktop app.** Parallel sessions, diff review and a background task panel that lists the subagents. Connectors
  mentioned: GitHub, Slack and Linear. It has no task board.
- **Agent view** (`claude agents`), in research preview. A supervisor process keeps sessions alive without an open
  terminal. The states are: working, needs an answer, idle, done, failed, stopped. You can answer questions from
  there, but a permission request requires entering the session. Subagents do not appear as rows.
  `claude agents --json` is the supported way to read the state from outside.
- **Agent SDK.** "A library that runs the Claude Code binary". It provides the permission and question function, the
  mark that ties each message to its subagent, and session resume.

### What all of them lack

- None brings several boards and a chat together into a personal list. None reads Teams, Jira or ClickUp.
- None plans the next tasks across sources.
- None shows the subagent tree of several sessions live. The official view leaves subagents out.
- None has a setup wizard for people who do not program.

This set is what justifies Crowd Control existing.

### What is worth reusing

| Idea | From where |
|---|---|
| The session states and the "needs an answer" group | Agent view |
| A service that outlives the screen | Agent view, claudecodeui |
| Sharing `~/.claude`, so the session stays usable in the terminal | claudecodeui |
| Worktree per task, with cleanup | vibe-kanban, Conductor, Nimbalyst |
| Starting work from an issue | Conductor |
| Not depending on a hosted service | The vibe-kanban lesson: the board died with the company |

### Why not start from one of them

- The ones most similar to the request have an AGPL license. They can be read as reference, but their code does not
  come in here.
- The closest one with a permissive license is a full editor, with another focus.
- What all of them lack is exactly the center of this project: to-dos from several sources and setup from the screen.

The decision is to build our own base and reuse the ideas.

## 2. How to drive Claude Code from outside

The detail stayed in the `crowd-control-classic` repository, in `docs/motor-claude-code.md`. The points that decided the
old panel's architecture:

- The package is `@anthropic-ai/claude-agent-sdk`, version 0.3.332 on 25/11/2026.
- With no extra option, an SDK session reads the same configuration as the CLI: project, user and local.
- `canUseTool` receives both permission requests and questions with options, and can stay pending with no deadline.
- Subagent messages carry the parent's mark. The whole tree can be built.
- `listSessions()` and `getSessionMessages()` read the machine's sessions.
- The configuration accepts `http` hooks, which notify a local server.
- The experimental session API (`createSession`) was removed in version 0.3.142.
- Agent teams are a CLI feature, not configurable through the SDK.

### Authentication and plan

- The documentation says that whoever builds a product on the SDK must use an API key, and that third parties cannot
  offer claude.ai login in their products.
- The same page says this does not stop a person from signing in to Claude Code, unmodified, with their own
  subscription.
- A support article says that the separation of SDK usage, planned for June 2026, is paused: the SDK and
  `claude -p`, with plan login, keep consuming the subscription limits. Since 07/10/2026, the Max, Ultra and Team plans
  include monthly API credits, used with a key.

Reading for this project: using Claude Code on one's own machine, with one's own login, works today and consumes the
person's plan limit. Crowd Control only reads the account and the usage. The rule has been about to change before, so
the decision for the office is recorded separately (`docs/decisions/adr-0007-claude-authentication.md`).

### Progress signals

What Claude Code emits and what, in the old panel, served to draw a session's flow:

| Signal | What the documentation says |
|---|---|
| Agent task list | The tools are `TaskCreate`, `TaskGet`, `TaskList` and `TaskUpdate`. Tasks have three states and can depend on one another. The field names **are not documented**. They are on by default only in some models |
| Skill call | The agent calls the `Skill` tool. When the person types the command, the skill text enters as a message, and the `UserPromptExpansion` hook fires with the command name |
| End of a skill | There is no signal for a skill that runs in the main conversation. A skill in a separate context has its own result |
| Subagents | The parent's mark on each message and background task messages |
| Claude Code deterministic flows | Documented, with phases declared in the script. Exposing progress to a host program **is not documented** |
| Custom metadata in the skill header | Unknown keys are ignored, and there is no sign that they reach the host program. That is why the flow lives in a separate file |
| Holding a call | `canUseTool` can stay pending with no deadline. Hook functions have a deadline, of unstated duration |
| End of a turn the person interrupts | `Stop` does not run when the person interrupts, and `StopFailure` covers API errors only. No hook marks an interrupt, and the `idle_prompt` notification comes only about 60 seconds after Claude finishes responding. The transcript usually gets a main thread `user` entry starting with `[Request interrupted by user`, but not always (checked 2026-11-30) |
| Session presence | **Not documented.** Each interactive session keeps `<config dir>/sessions/<pid>.json` with `sessionId`, `status` and `statusUpdatedAt`. The status is `busy` while a turn or a background agent runs, `waiting` on a permission prompt, a question or a dialog, `idle` when nothing runs, and `shell` when idle with a background shell left. It changes at Esc even when a prompt cancelled before any answer leaves nothing in the transcript ([ADR-0055](decisions/adr-0055-claude-code-presence-ends-a-turn-it-dropped.md), checked on 2.1.334, 2026-12-02) |

## 3. Source APIs

The detail and the consequences are in `docs/connectors.md`.

| Source | Fact | Source of the fact |
|---|---|---|
| Teams | Reading chats needs delegated `Chat.Read`, without administrator consent | Graph permissions reference |
| Teams | Reading channel messages with delegated permission requires administrator consent | Graph permissions reference |
| Teams | Change notifications require a public HTTPS address | Graph notifications documentation |
| Teams | There is no "my mentions" address. The message carries the list of people mentioned | Graph messages documentation |
| Teams | Teams-specific numeric limits | **not confirmed** |
| Jira | Search is `/rest/api/3/search/jql`. The old one was removed | Atlassian knowledge base |
| Jira | The points-based quota (since 02/03/2026) applies to OAuth apps. API tokens are not affected | Jira rate limit documentation |
| Jira | A webhook created through the API expires in 30 days | Jira webhooks documentation |
| ClickUp | 100 requests per minute per token on most plans | ClickUp rate limit documentation |
| ClickUp | Official MCP server in beta, OAuth only | ClickUp documentation |
| GitHub | A 304 response to a conditional request does not count against the quota | GitHub API best practices |
| GitHub | Search allows 30 requests per minute | GitHub search documentation |
| GitLab | Limit per plan, with two different numbers in the documentation | **not confirmed** |

## 4. Base choices

| Subject | What the sources say | Decision |
|---|---|---|
| Packaging | The SDK runs the Claude Code binary from a Node process. Tauri would run Node as a sidecar binary, and the official guide only covers short-lived processes | Separate Node service, panel in the browser. A tray shell comes later |
| Database | Drizzle supports `better-sqlite3`, `node:sqlite` and libsql. `node:sqlite` is still a release candidate. Switching to Postgres needs a second schema | `better-sqlite3` with Drizzle, behind a port |
| Real time | SSE over HTTP/1.1 is limited to 6 connections per domain | WebSocket for events, HTTP for commands |
| Components | Radix Primitives keeps shipping new versions. shadcn/ui switched to Base UI by default and states that Radix was not abandoned | Radix, isolated in its own package |
| Styling | Tailwind v4 is the current version | Tailwind v4 |
| Drag and drop | dnd-kit comes with keyboard and screen reader support built in. Atlassian's library leaves accessibility to the user | dnd-kit, plus the "Mover para…" ("Move to…") menu |
| Tree | React Aria Tree is accessible and virtualized | React Aria Tree, to be confirmed with a prototype |
| Flow graph | React Flow (`@xyflow/react`, MIT) has keyboard and focus by default and accepts nodes inside nodes. Its documentation points to an open dagre defect with groups linked to outside nodes, and presents elkjs as the more capable option | React Flow with elkjs |
| Step wizard | React Hook Form documents multi-step forms with one schema per step | React Hook Form and Zod |
| Secrets | keytar was archived in 2022. `@napi-rs/keyring` ships prebuilt binaries (maintenance **not confirmed**) | `@napi-rs/keyring`, to be confirmed in phase 0 |
| Plugin contract | Grafana asks for `query` and `testDatasource`. Raycast draws the preferences from the manifest. n8n separates the credential from the node | Manifest with a configuration schema, connection test, cursor-based sync |

## Sources

### Existing tools

- https://raw.githubusercontent.com/BloopAI/vibe-kanban/HEAD/README.md
- https://www.vibekanban.com/blog/shutdown
- https://raw.githubusercontent.com/winfunc/opcode/main/README.md
- https://www.conductor.build/llms-full.txt
- https://github.com/Nimbalyst/nimbalyst
- https://raw.githubusercontent.com/smtg-ai/claude-squad/main/README.md
- https://raw.githubusercontent.com/slopus/happy/main/README.md
- https://github.com/siteboon/claudecodeui
- https://github.com/imbue-ai/sculptor

### Claude Code

- https://code.claude.com/docs/en/desktop
- https://code.claude.com/docs/en/agent-view
- https://code.claude.com/docs/en/agent-sdk/overview
- https://code.claude.com/docs/en/agent-sdk/user-input
- https://code.claude.com/docs/en/legal-and-compliance.md
- https://code.claude.com/docs/en/tools-reference.md
- https://code.claude.com/docs/en/skills.md
- https://code.claude.com/docs/en/workflows.md
- https://code.claude.com/docs/en/agent-teams.md
- https://code.claude.com/docs/en/hooks
- https://code.claude.com/docs/en/common-workflows ("Work with images": an image path in the prompt, checked on 02/12/2026)
- https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan

### APIs

- https://learn.microsoft.com/en-us/graph/permissions-reference
- https://learn.microsoft.com/en-us/graph/api/chat-list-messages?view=graph-rest-1.0
- https://learn.microsoft.com/en-us/graph/change-notifications-delivery-webhooks
- https://learn.microsoft.com/en-us/graph/teams-changenotifications-chatmessage
- https://developer.atlassian.com/cloud/jira/platform/rate-limiting
- https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-webhooks
- https://developer.clickup.com/docs/rate-limits
- https://developer.clickup.com/docs/connect-an-ai-assistant-to-clickups-mcp-server
- https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api
- https://docs.gitlab.com/user/gitlab_com/rate_limits/

### Technical base

- https://v2.tauri.app/learn/sidecar-nodejs/
- https://orm.drizzle.team/docs/connect-node-sqlite
- https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events
- https://www.radix-ui.com/primitives/docs/overview/releases
- https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default
- https://raw.githubusercontent.com/clauderic/dnd-kit/main/README.md
- https://atlassian.design/components/pragmatic-drag-and-drop/accessibility-guidelines/
- https://react-aria.adobe.com/Tree
- https://reactflow.dev/learn/advanced-use/accessibility
- https://reactflow.dev/learn/layouting/sub-flows
- https://reactflow.dev/learn/layouting/layouting
- https://www.npmjs.com/package/@xyflow/react
- https://react-hook-form.com/advanced-usage
- https://www.npmjs.com/package/keytar
