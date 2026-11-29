# ADR-0004 — A task source is a connector, and the first one is the bridge to the skills

- **Status:** accepted
- **Date:** 25/11/2026

## Context

To-dos come from boards, from code hosting and from chat, and new sources will appear. The panel runs without a public
address. The projects already have scripts that read these sources and resolve each team's status rules.

## Decision

1. Every source comes in through a **connector** with a single contract: a manifest with a configuration schema, a
   connection test, sync with a cursor and optional actions. The local service keeps the credentials.
2. Every connector works by **periodic polling**. Webhooks are not a requirement.
3. The first connector is the **bridge to the skills**: it calls the projects' collection scripts and converts their
   output.
4. A native connector is only born for what the bridge does not reach. The first one is Microsoft Teams.

## Consequences

- Registering a project already brings its sources, without configuring anything in the panel.
- The panel and the queue skill show the same thing, because they use the same code.
- A new source does not change the screen: the assistant step and the controls are born from the manifest.
- A to-do takes up to two minutes to appear. An agent's question does not go through a connector and arrives right
  away.
- The bridge depends on the scripts' output format, which therefore gets a version number.

## Rejected alternatives

- **Webhooks.** They require a public address in every source researched.
- **Official MCP servers as connectors.** They were made for a model to call, not to sync with a cursor, and some only
  accept OAuth. They remain the agent's path inside the session.
- **Native connectors for everything from the start.** It would duplicate the rules that each project's adapter already
  resolves.
