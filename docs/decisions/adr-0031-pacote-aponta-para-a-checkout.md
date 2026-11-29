# ADR-0031 — The extension package points to the checkout, without carrying the service

- **Status:** accepted
- **Date:** 27/11/2026

## Context

Phase 5 installs the extension through a `.vsix` package. The extension starts the service when it is not up
([ADR-0029](adr-0029-extensao-do-vscode.md), item 11). Two ways were possible: the package carries the service and
the screens, or the package points to a checkout of the repository, where the service already runs.

Measured on 27/11/2026 on this machine (macOS, arm64):

- The service reads the account through the Agent SDK. Its platform package is **366 MB**
  (`claude-agent-sdk-darwin-arm64`).
- The database uses `better-sqlite3`, which is native. It brings one binary per platform (2 MB each) and only loads on
  the Node it was built for.
- The service needs Node 24. The extension's Node is VS Code's, which is a different one. Carrying the service in the
  package does not remove the need for Node 24 on the machine.

## Decision

1. **The package carries only the extension** (`dist/extension.cjs`, the icon and the manifest).
2. **The package records, when it is built, the checkout folder it came from.** The extension starts the service
   through that folder's `bin/crowd-control`. The `crowdControl.repository` setting changes the folder, and the
   `crowdControl.serviceCommand` setting changes the whole command.
3. **The extension finds Node the way `bin/crowd-control` does:** the `.nvmrc` version, in the nvm folder, or the
   `node` on the PATH, if it is the same version. Without it, the status bar says which Node is missing and how to
   install it. Nothing starts.
4. **One start at a time.** Before starting the service, the window creates `service.lock` in the data folder,
   exclusively. The other window that finds the file waits for the service to answer. A file from a dead process, or
   older than one minute, counts as abandoned.
5. **The service stays up** after the last window closes, as ADR-0029 says. Decision 1 of the plan closes this way.

## Consequences

- The package is under 1 MB and serves any platform. It only works on the machine that has the checkout, with
  `pnpm install` done. Installing is a local package, not a publication.
- The first start runs `pnpm start`, which builds the screens before starting the service: it takes a few seconds.
- Moving the checkout to another place requires the `crowdControl.repository` setting, or a new package.

## Rejected alternatives

- **Carrying the service and the screens in the package.** Hundreds of MB because of the Agent SDK, one package per
  platform because of `better-sqlite3`, and Node 24 would still be missing.
- **Running the service on VS Code's Node.** The version changes with every VS Code, and the native binary would
  break.
- **Always asking for the folder in a setting.** Installing and opening a folder would no longer be enough.
