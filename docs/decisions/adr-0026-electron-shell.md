# ADR-0026 — The Electron shell: tray, separate service and locked window

- **Status:** accepted. No Apple signature, by decision; macOS only for now
- **Does not apply in this repository since ADR-0029**
- **Date:** 25/11/2026

## Context

ADR-0002 asked for a shell to install without a terminal: a tray icon that starts the service and opens the panel,
with the service in a separate process. The shell's window loads the panel, which talks to a service able to run
agents.

## Decision

1. **`apps/desktop`, with Electron 45.3.0 pinned.** The shell's build does not enter `pnpm gate`. The gate runs only
   the tests of its rules, which do not import Electron.
2. **The service is a separate process.** In development, it is the same command as in the terminal, on the
   repository's Node. In the app, it is the packaged service, run by the binary itself with `ELECTRON_RUN_AS_NODE`. It
   does not die if the shell crashes, and the next shell finds it.
3. **The shell only trusts a service that proves it is its own.** The service writes `service.json` (pid and port) to
   the data folder, with access for the owner only. The shell uses a service already running only if the pid is alive
   and the port answers like the panel. It hands the token only to the process it just started, or to that proven
   service. A port taken by another program: the shell warns and starts nothing.
4. **The window gets in through the cookie, not the link.** The token goes into an `HttpOnly` cookie of the window's
   session. The address never carries it.
5. **The window is locked.** `contextIsolation`, `sandbox` and `webSecurity` on, `nodeIntegration` and `webview` off,
   no preload. The session only loads the service's address on `127.0.0.1`. An outside link opens in the system
   browser. Navigating outside, attaching a `webview` or asking for a permission beyond notification and copy is
   refused.
6. **Tray:** open the panel, start or stop the service, open at login and quit. Stopping the service, or quitting,
   with agents working asks for confirmation and says how many stop. A service opened outside the app is not stopped
   from the tray.
7. **A single instance.** Opening again brings up the window that exists.
8. **Closing the window stops nothing.** The shell stays in the tray.
9. **The service's `PATH` is the one from the person's login shell,** so it finds `claude`, `gh` and Python, even
   when opened from Finder.
10. **Unsigned local image:** `pnpm --filter @crowd-control/desktop dist:mac` builds the `.dmg`.

## Consequences

- The app goes over 800 MB, almost all of it the Claude Code binary that comes with the Agent SDK. The `.dmg` is
  320 MB.
- The binary accepts running as Node (`ELECTRON_RUN_AS_NODE`). To remove that, the service moves to a
  `utilityProcess` and the run-as-Node fuse goes away. This does not depend on an Apple signature: the packager's own
  local signature is enough. It stays as an item of phase 6.
- **The app will not have an Apple signature** (decision of 25/11/2026). An image built on the machine itself opens
  normally. An image downloaded from elsewhere only opens after the person allows it in System Settings, Privacy and
  Security, "Abrir mesmo assim" ("Open Anyway"). The getting-started guide explains this step. Without a signature
  there is also no automatic update through the macOS mechanism: updating means installing the new image over the
  old one, and the data stays in the user's folder, outside the app.
- The download of Electron and of what the packager downloads uses the system certificates (`--use-system-ca`). On a
  network that inspects TLS, Node does not trust the company's authority without it. Electron's checksum is the one
  pinned in the package.

## How it is proven

`pnpm --filter @crowd-control/desktop proof` opens the shell with the simulated engine in a scratch folder and checks
fourteen points: the window opens the panel, with no token in the address, opens the machine settings with the files
loaded on demand, every panel file is served (also after reloading on an inner screen), a missing file answers 404,
the window is isolated and without Node, does not reach outside the machine, does not navigate outside, the service
runs in another process, the second copy yields to the first, closing the window keeps the service and quitting
stops the service it started. With `CROWD_CONTROL_PROOF_APP` pointing to the `.app` binary, it checks the packaged
app.

## Rejected alternatives

- **Tauri.** Already rejected in ADR-0002: the SDK requires Node.
- **`utilityProcess` now.** The service would die along with the shell, and so would the agents.
- **Opening the panel in the system browser.** It works, and it is what the terminal command does. The shell exists
  for whoever does not want a terminal, and its own window allows locking navigation.
