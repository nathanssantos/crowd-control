# ADR-0002 — Local service separate from the web panel

- **Status:** accepted
- **Date:** 25/11/2026

## Context

The agents run for minutes or hours and need to keep going when the window closes. They use the repositories, the
tools and the credentials of the machine of whoever asked. Later, the panel needs to serve other devs and people who
do not program.

## Decision

Crowd Control has two pieces, on each person's machine:

- a **local service** in Node, owner of the sessions, the data and the connections;
- a **web panel**, opened in the browser, that only draws and sends commands.

The service listens only on `127.0.0.1`.

Easy installation comes from an **Electron shell**, which arrives in phase 3: installer, tray icon, and nothing more.
It starts the service as a separate process and opens the panel. Electron was chosen for the shell because it already
ships Node, which the Agent SDK requires.

## Consequences

- Closing or reloading the panel does not bring down any agent.
- The Agent SDK runs in its own environment, a Node process, without adaptation.
- Until the shell exists, installation is a dev thing: Node and a command.
- The native pieces (database and terminal) have to be rebuilt for Electron, and the app goes past 100 MB.
- Installing without a security warning requires a signed app. This is left for phase 6.
- A local service that runs commands is a target. The controls in `docs/seguranca.md` come in the first phase.

## Rejected alternatives

- **Tauri app from the start.** The SDK requires Node, which in Tauri becomes a sidecar binary. The official guide only
  covers short-lived processes, and keeping agents alive there would be our work.
- **Electron app with everything inside the main process.** It ties the agents' lifecycle to the window's. Electron
  stays as the shell, with the service in a separate process.
- **Shared server that runs the agents.** The agents need each person's machine. A server that commands other people's
  machines also breaks the project's security rule.
