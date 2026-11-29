# ADR-0016 — Task profiles: which model and which effort

- **Status:** accepted
- **Does not apply in this repository since ADR-0029**
- **Date:** 25/11/2026

## Context

Model and effort decide an agent's quality, speed and spending. In the terminal this is chosen with a command, session
by session, and the default comes from the machine's configuration. In a panel with several agents, the person needs a
simple, visible rule: heavy tasks at the maximum, small tasks without waste.

The SDK accepts the model and the effort when starting a session and allows changing both in the middle of it. It also
reports the available models and the effort levels each one accepts.

Proof of 25/11/2026: with the default profiles, the main agent launched two subagents without the request stating the
level. It asked for `medium` effort to read a title and `xhigh` to evaluate a document.

## Decision

1. **Two task profiles,** kept in the panel's configuration:

   | Profile | Model | Effort |
   |---|---|---|
   | "Tarefa complexa" ("Complex task") | Opus | `high` |
   | "Tarefa simples" ("Simple task") | Opus | `medium` |

   Both are editable. The default profile of a new request is the complex one.
2. **The request says the engine, and there is a single control.** It sits in the writing box and in the new request:
   a button that shows the model and the effort of the next request, with an effort menu and a model menu. The levels
   that are those of the two profiles carry the label "tarefa complexa" and "tarefa simples". A request without a
   choice keeps what the session already has. The session header only shows what is in use. On 25/11/2026 a second
   control in the header, which did the same thing, was removed.
3. **The session remembers the last choice.** Changing the profile midway switches the model and the effort before
   delivering the request.
4. **Any pair is still possible:** the menu picks the model and the effort by hand. When the pair is that of a profile,
   the session goes back to following that profile, and changes along with it if the profile changes in the settings.
5. **The panel does not guess the complexity.** It does not classify the request's text. Later on, each skill's button
   may declare its profile (`docs/skills-and-setup.md`): logging hours is born simple, implementing is born complex.
6. **The project's agent chooses the level of each subagent.** At the start of the session, the panel hands the two
   profiles to the main agent, as an instruction appended to the end of Claude Code's instructions. For each subagent
   it launches, it decides whether the delegated task is complex or simple and passes the model and the effort in the
   call. It is what the main thread already does in the terminal.
7. **The agent type's file wins over the profile.** When the definition in `.claude/agents` already pins the model or
   the effort, the main agent keeps the definition.
8. **What counts is what is observed.** The identity line shows the model and the effort the engine reported. If the
   engine lowers the requested effort, the screen shows what is in use and what was requested.

## Consequences

- The spending becomes predictable: the person knows what each request will use before sending it.
- Changing what a profile means reaches, on the next answer, the sessions running on it.
- The choice depends on the person marking the request. A small request sent as complex spends more than it needed.
- The choice of each subagent's level belongs to the main agent. The panel shows what was requested and what the
  engine reported, and the person sees when a subagent ran at a level they did not expect.
- The levels instruction comes in when the session starts. Changing the profiles reaches the main agent on the next
  answer, and the subagents' choice when the session is resumed.
- The panel's default overrides the machine's default model. To use Claude Code's default, the profile accepts
  "sem modelo definido" ("no model set").

## Rejected alternatives

- **A single model for everything.** Either it spends too much on the small tasks, or it delivers less on the big ones.
- **Classifying the request automatically.** It would be a model call outside Claude Code, or a guess by text length. A
  wrong guess costs a lot in both directions, and the person would not see why.
- **Only the model and effort selector, without profiles.** It forces thinking about two fields on every request.
- **The panel pinning the model and the effort of each subagent type.** It would create a second source for what the
  project's files already define, and it would take from the main agent the decision that is its own.

## Change on 25/11/2026

The complex task's default effort went from `xhigh` to `high`. Whoever wants more effort on a request chooses it on the
engine button. The proofs before this date mention `xhigh`, which was the default then.
