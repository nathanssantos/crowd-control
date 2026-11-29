# ADR-0006 — Technical base

- **Status:** accepted, with two items to confirm in phase 0
- **Date:** 25/11/2026

## Context

The panel needs a base that an office can maintain: a single language, maintained libraries and accessibility without
extra work. The front with Tailwind and Radix was a request of the project.

## Decision

| Layer | Choice |
|---|---|
| Language | Strict TypeScript, in the panel and in the service |
| Repository | pnpm and Turborepo |
| Service | Node with Fastify |
| Database | SQLite with `better-sqlite3` and Drizzle, behind a port |
| Panel | React, Vite, Tailwind v4 |
| Components | Radix Primitives, wrapped in `packages/ui` |
| Kanban | dnd-kit, plus the "Mover para…" ("Move to…") menu |
| Tree | React Aria Tree, isolated in `packages/ui` (to confirm) |
| Flow graph | React Flow (`@xyflow/react`) with elkjs |
| Fonts | Geist and Geist Mono, embedded in the panel (`docs/desenho.md`) |
| Icons | Phosphor, a single family, through `packages/ui` |
| Lint and formatting | Typed, strict ESLint, and Prettier (`docs/qualidade.md`) |
| Forms | React Hook Form and Zod |
| Terminal | xterm.js and node-pty |
| Secrets | `@napi-rs/keyring` (to confirm) |
| Tests | Vitest, Playwright and contract tests |

The screens import only from `packages/ui`. None imports Radix, dnd-kit, React Aria, React Flow or the icon library
directly.

## Consequences

- Swapping the component library, if it is ever needed, stays inside one package.
- Swapping the database means writing another implementation of the port. The Drizzle schema for Postgres is a second
  file.
- Two unstyled component libraries live side by side (Radix and React Aria). The `ui` package hides this.
- Native pieces (terminal, vault, database) need a binary per system. The proof on Windows is in phase 3.

## To confirm in phase 0

- The maintenance of `@napi-rs/keyring`.
- Whether the React Aria tree handles the volume and the design, with a prototype.

## Rejected alternatives

- **Ready-made shadcn/ui.** Its default became Base UI. The project asked for Radix, which is still maintained. The
  components stay ours, in a package.
- **Atlassian's drag-and-drop library.** It leaves keyboard and screen reader up to whoever uses it.
- **`node:sqlite`.** It is still a release candidate for stable.
- **The react-icons aggregator.** It brings dozens of families in the same package and invites mixing them. A single
  family installed directly is lighter and gives access to its weights.
- **dagre to position the graph.** The React Flow documentation records an open defect with groups linked to outside
  nodes. The loop has exactly this design.
- **Embedded Postgres database from the start.** It only pays off if the team server is certain, and it is not.
