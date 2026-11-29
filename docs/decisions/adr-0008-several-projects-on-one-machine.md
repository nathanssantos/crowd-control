# ADR-0008 — Several projects on one machine: isolation per project, arbitration by the machine

- **Status:** accepted. The queue mechanism is confirmed in phase 0
- **Date:** 25/11/2026

## Context

The panel orchestrates several projects at the same time. Each project has its own skills, its own rules and its own
sources. They all compete for the same machine and the same Claude plan: two full gates together make the machine
slow, two end-to-end tests can use the same ports, and every session spends the same limit.

A loop's mode already limits the agents inside that loop. Nothing limits the sum across projects.

## Decision

1. **Isolation per project.** Every session is born in a project's directory and loads only its configuration.
   Permission policy, sources, actions, loops and worktrees belong to the project.
2. **One view for all.** The attention box, the agent tree, the task list and the plan are single. Every item says
   which project it comes from.
3. **Machine budget.** There is a ceiling of sessions and agents at the same time, summing all projects. It applies on
   top of each loop's mode.
4. **Heavy work queue.** The heavy commands come from each project's adapter. The project declares the exclusive
   resources of each one (ports, containers). The local service holds the call until the resource is free.

## Consequences

- Several projects can run without one bringing down the other's test.
- A gate's measured time becomes reliable again, because it does not share the machine with another.
- A session in the queue looks stopped. The tree needs to say "na fila da máquina" ("in the machine's queue"), with
  what it is waiting for.
- A session open in the terminal stays outside the queue. The panel only warns when it collides with another.
- The project needs to declare the exclusive resources. Without the declaration, the queue uses the default rule: one
  heavy job at a time.

## To confirm in phase 0

The call is held in the permission function (`canUseTool`), which the documentation says can stay pending with no
deadline. Hook functions have a deadline and cannot be used to hold. Still to confirm:

- Whether a `PreToolUse` hook can send to the permission function a command that a project rule already allowed. If it
  cannot, the alternative is to deny the call with the message "na fila" ("in the queue"), and notify the session when
  the resource is free.

## Rejected alternatives

- **One local service per project.** It isolates well, but nobody sees the sum. The collision between projects would
  remain without an owner.
- **Only warning about the collision, without a queue.** Simpler, but it leaves to the person the work the panel exists
  to take away.
- **Leaving the limit only to the loop's mode.** The mode does not know another project is running.
