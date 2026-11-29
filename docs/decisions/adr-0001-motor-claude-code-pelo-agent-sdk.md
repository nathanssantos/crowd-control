# ADR-0001 — The engine is Claude Code, driven by the Agent SDK

- **Status:** accepted
- **Does not apply in this repository since ADR-0029**
- **Date:** 25/11/2026

## Context

The panel needs the same power the terminal gives today: the project's skills, the reviewer agents, the hooks, the
MCP servers, the subagents and the questions with options. Reimplementing this would mean redoing Claude Code, and it
would always lag behind it.

## Decision

Every Crowd Control agent is a Claude Code session. The local service creates and drives the sessions through the
Claude Agent SDK for TypeScript, which embeds Claude Code itself and reads the same configuration as the CLI.

Only one package imports the SDK (`packages/agent-runtime`). It converts the SDK's messages into Crowd Control events.
The rest of the system does not know the SDK.

## Consequences

- A project's skills, agents, rules and hooks work without adaptation.
- Questions and permissions arrive as function calls, with structured data. The screen does not parse terminal text.
- The panel inherits Claude Code's changes with each version, for better and for worse. The SDK version stays pinned,
  and a version bump runs the contract tests.
- How Claude authenticates is still open ([ADR-0007](adr-0007-autenticacao-do-claude.md)).

## Rejected alternatives

- **Wrapping the terminal** (reading and writing a pseudo-terminal). It gives full parity, but the screen would have to
  parse colored text to find questions, permissions and subagents. It breaks with every visual change in the CLI. It
  stays only as an emergency exit, in the embedded terminal.
- **Headless CLI, with JSON input and output** (`claude -p`). Other tools do it this way. Approval goes through a
  protocol the documentation mentions without specifying, and the rest (interrupting, changing mode, listing sessions)
  would have to be redone. The documentation points to the SDK for full programmatic control.
- **Our own engine on top of the messages API.** It would be another product, without the skills and agents that
  already exist.
- **Only observing the CLI through hooks.** It shows, but does not drive. It becomes the observation mode, which
  complements the engine.
