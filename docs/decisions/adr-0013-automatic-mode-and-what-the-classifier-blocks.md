# ADR-0013 — Automatic mode as the default, and what the classifier blocks becomes an approval request

- **Status:** accepted
- **Does not apply in this repository since ADR-0029**
- **Date:** 25/11/2026

## Context

Claude Code has an automatic mode: a classifier approves or denies each action, without asking. Whoever leaves several
agents running wants this mode always on. The problem is what happens when the classifier denies: in the terminal, the
action is blocked, the agent is told and goes another way, or stops. The person only finds out later.

The SDK, in automatic mode, has three outcomes for an action:

1. the classifier approves, and the action runs;
2. the classifier cannot decide, and the SDK asks the host program, through the permission function;
3. the classifier denies. The SDK reports it through a hook (`PermissionDenied`), which can return "you may retry".

Experiment of 25/11/2026, with Claude Code 2.1.332: the denial hook can keep waiting, and, if it returns "retry", the
agent repeats the same call. A `PreToolUse` hook that approves this call lets it through.

## Decision

1. **The agents' default mode is a panel setting.** Whoever chooses "Automático" ("Automatic") has every new session,
   and the ones that already exist, in this mode. The factory default is still "Perguntar antes de agir" ("Ask before
   acting").
2. **What the classifier does not decide** arrives as an ordinary pending item. This already belongs to the SDK.
3. **What the classifier denies also becomes a pending item,** and the agent keeps waiting. The pending item shows the
   exact action and the classifier's reason.
4. **Approving releases that action, once.** The approval applies to the same tool with the same input, serves a
   single attempt and disappears at the end of the turn. It does not become a rule.
5. **Denying keeps the block.** The card's initial focus is on deny, and it does not offer "always allow".
6. **A project deny rule has no approval.** Only what came from the classifier becomes a pending item. What a rule
   blocked stays blocked, and the panel does not ask.
7. **The same request is not made twice.** If the same action is blocked again, the block stays.

## Consequences

- The agents can be left in automatic without losing control: nothing the classifier blocked runs without the person's
  yes, and nothing stays blocked in silence.
- The person's approval overrides the classifier for that call, including a hard block. This is equivalent to approving
  the same action in manual mode: the person saw the exact command and said yes.
- The agent stays stopped while the person does not answer. The hook waits up to 12 hours. After that the block stays.
- The approval depends on the agent repeating the identical call. If it changes the command, the classifier judges
  again.

## Changing mode in the middle of a turn

Measured on 25/11/2026, on the real engine: the person switched the session to automatic while the agent was working.

- The engine confirmed the new mode right away.
- The tool call the model was already writing still followed the old mode, and asked for permission.
- The next call already went through automatic, without a request.

That is why the screen warns, when the mode is changed while the agent is working: "Vale a partir do próximo passo do
agente." ("Applies from the agent's next step.") A request that still arrives carries the reason the engine gave, and
the person answers it like any other.

The service records the mode the engine says is in effect, not the requested mode. If the two differ, the session gets
a warning.

## Rejected alternatives

- **Only logging the denial.** It is the terminal's behavior, and it is what the person does not want: to find out
  later.
- **Switching the session to manual mode at each denial.** It takes the agent out of automatic because of one action.
- **Creating a permission rule on approval.** The approval is for one action the person saw, not for a class of
  actions.
- **Loosening the classifier through configuration.** It changes the security criterion of every action.
