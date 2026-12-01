# ADR-0052: a spoken request is matched to its turn by the transcript

- **Status:** accepted
- **Date:** 01/12/2026
- **Amends:** [ADR-0039](adr-0039-voice-on-a-project-conversation.md) (voice on a project conversation) and
  [ADR-0042](adr-0042-follow-the-live-project-conversation.md) (follow the live project conversation). The typing, the
  hooks and the final-answer speech stay as they were. What changes is how a request finds the turn that answers it.

## Context

On 01/12/2026 the owner talked by voice to a project conversation that ran a `/workflow-loop`. Claude Code also got
loop ticks (a `CronCreate` job), subagent hand-backs and task notifications. Many answers were only written: the face
never spoke them, and often never showed them.

The event store and the session transcript (UTC) show five causes.

1. **A request typed while Claude Code works is folded into the running turn.** At 19:02:58 the face typed "Me dá um
   resumo aí de como você vai executar o card." The transcript logs `queue-operation enqueue`, a `queued_command`
   attachment (`origin.kind: human`) and, at 19:03:04, `remove` with `reason: absorbed_mid_turn`. No new turn started:
   the running one went on for 334 s and wrote its only text at 19:04:53. The prompt hook still fired at the enqueue.
   The brain took every prompt as the start of a turn, so it closed the running reply with no text (caption
   `project-5-typed-2`, `failed`, `cut`, and `the turn project-5-typed-2 ended with no answer text` in the service
   log). It did the same to the next request at 19:04:23. The text of 19:04:53 went to the third request. The same
   happened at 19:19:16, with a hand-back and a task notification in the same queue.
2. **A new prompt dropped the summary on the way.** At 19:19:46 the turn of "Script de hora…" ended with a long
   answer, and the brain asked for its spoken summary. At 19:19:49 the next request arrived and the brain cleared the
   pending summaries. The reply never got its `done` or `failed`. No assistant caption exists for it, and the face
   stayed `thinking` from 19:19:16 to the hang-up at 19:28:33.
3. **The start of a spoken request was reported only when the brain believed it was busy.** The runtime holds a request
   while its own turn runs, and settles the person's line when the brain reports the start. The brain decided "busy"
   from its own state, which did not count a reply being summarized. So 19:19:49, 19:20:59, 19:28:03 and 19:29:59 kept
   their person caption `open` forever. Their answers came with a turn id the runtime was not following, behind the
   reply of cause 2, and were dropped.
4. **A long request arrives as a paste.** At 19:55:48 the face typed 887 characters. Claude Code received them wrapped
   as `<pasted_content id="a1db">…</pasted_content id="a1db">`. The brain read the leading `<` as an engine message and
   ignored the request. Its reply never opened, the face stayed `thinking`, and the request of 19:57:26 waited behind
   it: its line was settled, its answer dropped.
5. **A reply taken while the previous one still spoke was lost.** The runtime has one turn slot. A request taken while
   the last answer was still being spoken was never opened, and its answer was dropped if it came before that speech
   ended.

The loop ticks were not a cause: their prompt (`/workflow-loop resume SOSU-2179`) is known from `session_crons`, and in
the transcript they start a turn with `turnOrigin: scheduled`. The hang-up was not a cause either: the voice already
follows its setting, not the call ([ADR-0049](adr-0049-the-voice-follows-its-setting-not-the-call.md)).

## Decision

**The brain matches a request to its turn by what the transcript says Claude Code did with it, never by counting
turns.**

- A request whose prompt hook arrives while a turn runs (its end is not in the transcript yet) waits. It is matched by
  its text, with the paste marks removed:
  - a `queued_command` attachment of the person with that text: the request was **folded into the running turn**. The
    running reply closes without words (`done`, never `failed`), the reply moves to the request, and its start is
    reported. When that turn ends, its final answer is spoken as the reply to the request. A second request folded into
    the same turn takes the reply the same way. The transcript decides this, because the model answers the folded
    message inside the running turn: Claude Code renders it as "Address the message above as you continue this turn",
    and the final text answers it;
  - a user entry with that text: the request **starts the next turn**. The running turn ends with its own answer, and
    the next one answers the request;
  - the hook can arrive after the entry was written, since the observation hooks are asynchronous. The brain keeps what
    the transcript showed in the current turn, and matches it when the hook comes.
- A request typed with nothing running starts its turn at once, as before.
- **A loop tick opens a silent turn.** Its prompt is known from `session_crons`. A request folded into a tick makes it
  the request's reply. A request typed during a tick and taken as the next turn never gets the tick's answer. A reply to
  a spoken request is never silenced by the "⏳" mark. Ticks with no request stay silent, and an answer of a typed
  prompt that starts with "⏳" stays silent.
- **A stop that comes after its turn was already closed by the transcript is not applied to the next turn.** When the
  brain ends a turn because the transcript shows the next prompt (or a tick prompt arrives first), it remembers the
  last text of that turn, and the next stop with that text is taken as the late stop.
- **Hand-backs and task notifications** never open, close or take a person's reply: their prompts start with `<`, and
  their `queued_command` origin is `peer` or `task-notification`, not `human`.
- **A summary in progress is never dropped by a new prompt.** The events of later turns wait until the summarized
  answer is spoken and closed, so it is never spoken over the new turn and never left open.
- **Every spoken request reports its start** when Claude Code takes it. The runtime settles the person's line only if
  it was holding it.
- **No request stays open forever:**
  - a turn that ends with no text fails with "Não achei o texto da resposta…", as before;
  - a request still waiting after the session sat with nothing running for 5 s fails with "A fala ficou na fila da
    conversa e não foi respondida.";
  - a request typed but never received as a prompt fails after 15 s with "A fala foi digitada, mas a conversa não a
    recebeu como pedido.".
- **The runtime opens a reply taken while the previous answer still speaks** as soon as that speech ends, and its
  pieces wait for it.
- **A reply that ends with no text shows no caption** (owner's decision): the reply a later request took over, an
  interrupted turn and a silent loop answer leave nothing on the screen. Only replies with text show. A failed reply
  still shows its failed state.
- With no transcript path in the hooks, a prompt still starts its turn when it arrives, as before.

**A managed session knows, once, that its replies are spoken.** A session the service opens or hands over gets a
`SessionStart` hook. Its additional context says that the assistant reads the replies aloud (under the configured name),
that the session must never use `say`, AppleScript speech or any other local text-to-speech, nor save a memory about
reading answers aloud, and that a spoken question gets short plain text in the person's language. `SessionStart` fires
on start, resume and after a compaction, so it behaves as an instruction loaded once. Nothing is typed into the
session. This came after an agent,
asked why it had not spoken, ran macOS `say` and saved a memory to read every summary aloud, so the owner heard two
voices.

**A session the owner starts himself gets it too, when the face follows it** (owner's decision). The observation hooks
of `SessionStart` and `UserPromptSubmit` now wait for the service and print its answer. Every other observation hook
still runs apart. The command uses `curl --fail` with the observation curl configuration (connect 1 s, at most 2 s,
hook timeout 3 s), so a closed, slow or refusing service prints nothing. The service records the hook first, then
answers only for a session that is attached, or that runs in a VS Code terminal in a folder a face follows (an attached
folder or the folder in front). A subagent, a session the panel itself drives (`CROWD_CONTROL_MANAGED`) and any other
session get nothing. The hooks change, so the screen shows the installed observation as outdated until the owner
updates it.

**While the assistant is attached, the session talks to the person in the language of the selected voice** (the
project's voice, [ADR-0044](adr-0044-project-voices.md), or the assistant's own voice). The language comes from the
voice id: the first letter of a Kokoro voice (`a` and `b` English, `p` Brazilian Portuguese, `e` Spanish, `f` French,
`h` Hindi, `i` Italian, `j` Japanese, `z` Mandarin Chinese). An id it cannot read names no language, and the session
answers in the person's language.

- The start context says it explicitly takes precedence over other instructions about the language of talking to the
  person, even when the person writes or speaks in another language. Text meant for other people (pull request
  descriptions, cards, review comments, time entries, team messages), code and commits keep following the project's
  rules.
- It lives only in the service's hook context. Nothing is written in a project, its `CLAUDE.md` or the user's files,
  and nothing in a project names the assistant.
- When the voice of the session's folder changes to another language during the session, the first prompt after the
  change carries one line with the new language, as additional context of `UserPromptSubmit`. No other prompt carries
  anything about it, and a voice change within the same language carries nothing.
- `PROJECT_VOICE_RULE`, the system prompt of the conversations the service opens, no longer says to answer in the
  language of the question.

## Rejected alternatives

- **Speak the folded request's answer at the first text after the `queued_command`.** The model often keeps working
  after it reads the folded message, and its text between tools is not the answer. The final text of the turn is what
  the project conversation speaks for every request (ADR-0039).
- **Keep counting turns and only repair the summary.** The live evidence shows the count shifting one reply per folded
  request. Only the transcript says whether a prompt was folded or became the next turn.
- **Tell the session through each prompt.** That repeats the instruction on every turn and every call. The owner asked
  for an instruction loaded once; only a change of language is told again, once.
- **Write the language rule in the project's `CLAUDE.md`.** Several projects are team repositories, and the rule holds
  only while the assistant is attached.

## Consequences

- Tests: `terminal-brain.test.ts` (folded, next-turn, never-taken, hand-backs, summaries, ticks, pastes, unseen
  requests), `project-voice-turns.test.ts` (the runtime and the brain together, from the evidence), `runtime.test.ts`
  (a reply taken while the last answer speaks), `terminal-hook.test.ts`, `hand-over.test.ts`, `services.test.ts`,
  `terminal-prompts.test.ts` and `assistant-routes.test.ts` (the start guidance and the language of the voice).
- More tests: `observation-hooks.test.ts` (the answered command with a real `curl`), `observation-http.test.ts`,
  `hook-installer.test.ts` and `project-conversation.test.ts` (which sessions the face follows).
- A session already running when the hooks are updated learns the guidance at its next resume or compaction.
