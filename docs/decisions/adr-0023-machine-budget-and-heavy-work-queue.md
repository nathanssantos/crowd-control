# ADR-0023 — The machine's agent budget and the heavy work queue

- **Status:** accepted
- **Does not apply in this repository since ADR-0029**
- **Date:** 25/11/2026

## Context

ADR-0008 decided that the machine arbitrates between projects: a cap on agents adding everything up, and a queue for
heavy work. It still had to say what counts as an agent, what happens to a request that does not fit, and how to hold
a command without spending tokens and without tying up the machine.

Measured on 25/11/2026, with the real engine (Claude Code 2.1.332 from SDK 0.3.332, against a simulated local API): a
`PreToolUse` hook of the service held a `Bash` for 75 s, longer than the default hook deadline, with the group's
deadline at 12 h. Once released, the command went through the permission and ran.

## Decision

### Budget

1. **What counts as an agent:** each panel session that is working, plus each subagent that runs. A session that
   waits for the person does not take a slot; its subagents do. A terminal session does not count: the panel does not
   control it.
2. **The cap is a setting** (`maxAgentsAtOnce`). With no value, there is no cap.
3. **A request that does not fit waits in the queue**, with the state "Na fila" ("Queued"). No process starts for it.
   The request enters the record right away, with the message, and the queue keeps the order.
4. **The queue moves on its own** when a slot opens: end of turn, a subagent that finishes, a session that stops, a
   cap that goes up. The order is the order of arrival. A message to a session that is already working does not need
   a slot.
5. **The panel never stops an agent because of the cap.** Lowering the cap only holds the next ones.
6. **The queue survives a restart,** with each request's images, and moves on its own on return. The person can take
   a request out of the queue.
7. **Agents of a service that died do not take a slot:** on return, the service marks them as stopped.

### Heavy work queue

1. **The project declares the heavy commands** in `.claude/crowd-control.json`, under the `heavyWork` key: name, the
   command pattern and the exclusive resources (ports, containers, `machine`). With no resource declared, the command
   uses the whole machine.
2. **The pattern matches each step of the command,** after removing the folder change, the variables, the redirection
   and the runners (`time`, `nohup`, `timeout N`). `*` accepts any text. Matching is linear, with no regular
   expression coming from the repository.
3. **The service holds the call in a `PreToolUse` hook** until the resources are free. No wait loop: the call stays
   still and spends no tokens. The agent, when released, gets a note with how long it waited, and the waiting time
   stays out of the command's measured time.
4. **First come, first served.** A command that collides with no one ahead does not wait.
5. **While the person decides a permission, the slot stays free.** If they approve, the command goes back to the
   queue.
6. **The slot comes back** when the command ends; when the command sent to the background ends there; when the
   subagent that ran it ends; at the end of the turn, if the engine reported nothing else; when the session closes;
   when the person interrupts.
7. **The session's instructions say which commands are heavy** and ask to just run the command, without waiting,
   retrying or probing.
8. **The screen shows who holds what:** on the home screen, the list of what runs and what waits, with who holds it;
   in the session, the command that waits its turn.

## Consequences

- Two gates from different projects do not run together; the measured time of each one is its own again.
- A command hidden inside a script (`./ci.sh`) only enters the queue if the script is declared.
- A terminal session does not enter the queue. The panel does not yet warn when it collides with heavy work.
- The hook holds for up to 12 h. After that the engine gives up and the call does not run.

## Rejected alternatives

- **Denying the call with "na fila" ("queued") and warning later.** The agent would have to try again, and each try
  spends tokens.
- **Holding in the permission function.** It is not called for a command that a project rule already allows.
- **Counting the session that waits for the person as an agent.** A question forgotten overnight would lock the whole
  machine.
- **Regular expression in the command pattern.** A bad pattern in a repository would lock the service.
