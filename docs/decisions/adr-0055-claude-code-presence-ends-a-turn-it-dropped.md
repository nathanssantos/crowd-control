# ADR-0055: Claude Code's own presence ends a turn it dropped

- **Status:** accepted
- **Date:** 02/12/2026
- **Amends:** [ADR-0052](adr-0052-a-spoken-request-is-matched-to-its-turn-by-the-transcript.md) (a spoken request is
  matched to its turn by the transcript). The hooks and the transcript stay the first source of a turn's start and end.
  What changes is the safety net when neither of them says the turn ended, and how a cut turn closes on the face.

## Context

On 02/12/2026 the owner reported: "sometimes, when I send a message and cancel it with Esc in the Claude Code input,
the face keeps thinking, but Claude Code already stopped". He asked for a review of every state the face shares with
Claude Code.

The evidence (event store, transcripts and Claude Code 2.1.334, all UTC):

1. **Esc before any answer leaves no trace.** At 18:58:59 the face typed a request into a running session. The prompt
   hook arrived and the face went `thinking`. The transcript holds the prompt and one `api-request` line, then nothing.
   The face stayed `thinking` until the owner switched windows at 19:00:29. The same shape is in 21 older turns: the next
   prompt has the same `parentUuid` as the cancelled one, because Claude Code rewinds a prompt cancelled before any
   answer and puts it back in the input. No `[Request interrupted by user` entry is written, and no `Stop` hook runs.
   When the answer had started, the transcript does get that entry, and the brain already ended the turn from it.
2. **Claude Code writes its own presence.** Each interactive session keeps `<config dir>/sessions/<pid>.json` with
   `sessionId`, `status` and `statusUpdatedAt`. The status is `busy` while a turn runs (or a background agent works),
   `waiting` while a permission prompt, a question or a dialog waits, `idle` when nothing runs, and `shell` when idle
   with only a background shell left. On a normal end the order is: the end of the turn in the transcript, then the
   `Stop` hook, then `idle` (19:15:31.860, 31.892 and 31.926 on 02/12). On the cancelled request of item 1 the status
   went `idle` at Esc, with nothing else.
3. **The observed session stays as the last hook left it.** After Esc on a permission prompt or a question (09:57:50 on
   30/11) the session kept `waiting`; after Esc mid-turn it kept `working`. With `waiting`, the face held every spoken
   request until the next hook, and after 10 s the service called the person for a prompt already gone.
4. **A queued request can be taken back.** Esc with requests queued behind a running turn writes
   `queue-operation popAll` with the request's text (19:06:30 on 01/12): the request returns to the input and the turn
   goes on. The brain kept waiting for it, and failed it 5 s after the turn ended.

## Decision

**Claude Code's presence file is the safety net for the end of a turn. The hooks and the transcript stay the first
source.**

- **A turn with no stop ends when Claude Code went idle.** While a turn is open and no `Stop` came for it, the brain
  reads the presence of the followed session every 100 ms. When the status is `idle` or `shell`, changed after the turn
  opened, and has held for 2 s, the turn ends:
  - if the transcript shows the turn's end, it finishes as if its stop came: the final answer is spoken;
  - otherwise it closes as cut: no words, no caption, never `failed`.
  - 2 s is the most the observation `Stop` hook can arrive late: its `curl` gives up after 2 s (`max-time = 2`). A stop
    that has not arrived by then never will.
- **It never cuts a turn that still works.** `busy` (a long tool run, a subagent, a background agent) and `waiting` (a
  permission prompt, a question) never end a turn. An idle status older than the turn is ignored. A turn whose stop
  already came keeps its own ending, so a turn waiting for background work is not cut.
- **A cut turn stops its voice at once.** The brain marks the `done` of an interrupted or dropped turn with `cut`. The
  runtime stops the speech of that turn, leaves `thinking`, and shows no caption for a reply with no text. The next
  request runs as usual.
- **A queued request taken back into the input closes as canceled.** On `popAll` with the text of a waiting request,
  the brain closes it with a cut `done`. The runtime settles the person's line as `canceled`, never `failed`.
- **The observed session settles too.** The terminal watch reads the same presence every second for a session that is
  `working` or `waiting`. When Claude Code is `idle` or `shell`, changed after the last hook, for 2 s, the session
  becomes `idle` with no wait. So the face stops holding spoken requests, the model and effort change can be typed, and
  nobody is called for a prompt already gone.
- **Both brains follow it.** A project conversation reads the presence of its session. The assistant's own terminal
  learns its session from each hook and reads the same file.
- **The file is read, never written.** The pid and the config directory come from the observation hooks; with no
  config directory the default one is read. A missing or unreadable file, or one of another session, gives nothing,
  and the turn waits for its stop as before.

## The states

What the face shows for each state of Claude Code, where it learns it, and how it recovers. "Thinking" is the face's
`thinking` state, with `rootTurnRunning` false for a project conversation.

| Claude Code | Face | Learns it from | Can get stuck? | Recovers by |
|---|---|---|---|---|
| Prompt submitted (typed or spoken) | `thinking`, the person's line settles | `UserPromptSubmit` hook | No | — |
| Working: tools, subagents, background tasks | `thinking` | transcript every 100 ms; presence `busy` | No | — |
| Waiting for a permission or a question | `thinking`; spoken requests are held | `PermissionRequest` and `Notification` hooks | No | the next hook, or presence (below) |
| Esc after the answer started, mid tool, or on a permission prompt | leaves `thinking` at once, voice cut, no caption | transcript `[Request interrupted by user` | No | — |
| Esc before any answer (prompt rewound) | was stuck `thinking` | nothing in hooks or transcript; presence `idle` | **Was** | presence: ends 2 s after idle, cut |
| Esc on a prompt: the observed session | was stuck `waiting`, held requests, called the person | presence `idle` | **Was** | presence: `idle` 2 s after |
| Esc with requests queued | the queued request failed after 5 s | transcript `queue-operation popAll` | **Was** (noise) | closes as canceled |
| Turn ended normally | speaks the final answer, then `idle` | `Stop` hook with its last message; transcript | No | — |
| Turn ended, `Stop` lost or never delivered | was stuck `thinking` until the next prompt | transcript end; presence `idle` | **Was** | presence: finishes and speaks 2 s after idle |
| Turn ended with no text | caption "Não achei o texto da resposta…", `failed` | `Stop` with no text | No | as ADR-0052 |
| API error, overloaded, rate or usage limit | speaks Claude Code's own message | `StopFailure`; transcript `<synthetic>` entry | No | — |
| Retrying after a rate limit | `thinking` | presence `busy` | No | — |
| Auto compaction during a turn | `thinking` | presence `busy`; the summary entry is not a prompt | No | — |
| `/compact`, `/model`, `/effort`, `/clear` | no turn opens | local commands run no prompt hook | No | — |
| Session resumed | the conversation follows it | `SessionStart` | No | — |
| Session ended or terminal closed mid-answer | caption "O terminal da conversa fechou…", `failed` | `SessionEnd`; terminal closed | No | as ADR-0039 |
| Process killed | the open turn fails as above | the watch finds the pid gone (15 s tick) | No | — |
| Loop tick | silent turn | `session_crons` in the stop; transcript `scheduled` | No | presence also ends a dropped tick, silently |
| A request folded into the running turn | the running reply closes, the request takes it | transcript `queued_command` | No | as ADR-0052 |
| A request typed but never received | fails after 15 s | no prompt hook | No | as ADR-0052 |
| A request queued but never taken | fails 5 s after nothing runs | no transcript take | No | as ADR-0052 |
| Subagent hand-back, task notification | silent turn | engine prompt (`<`) | No | as ADR-0052 |

## Rejected alternatives

- **End the turn when the observation says the session is idle.** The observation is built from the same hooks; after
  Esc it says `working` or `waiting` forever. It is the thing that needed a net, not the net.
- **The `idle_prompt` notification.** It comes about 60 s after Claude Code finishes, and its delivery after an
  interrupt is not documented.
- **A timer on silence in the transcript.** A tool can run for minutes without a line; any timer long enough for that
  leaves the face thinking for minutes after an Esc, and any shorter one cuts real work.
- **Read the terminal screen.** The service does not read the terminal's text, and the status line is drawn, not
  written as data.
- **End at once on idle, with no wait.** The `Stop` hook is asynchronous; it usually comes before `idle`, but may come
  after. Cutting first would lose an answer whose stop carried the text.

## Consequences

- The presence file is not part of Claude Code's documented interface. If it moves or changes its fields, the reader
  gives nothing and the behaviour is the one before this decision. `docs/research.md` records the fact and its check.
- Not done, and a question for the owner: while Claude Code waits for a permission or a question in the terminal, the
  face still shows `thinking`. Showing the face's waiting state there is a screen change.
- Tests: `claude-presence.test.ts`; `terminal-brain.test.ts` (dropped turn, the next request, long work, permission and
  question waits, stale idle, a stop that waits for background work, a lost stop, no presence, `popAll`);
  `project-voice-turns.test.ts` (the runtime and the brain together, with a real presence file); `runtime.test.ts` (a
  cut turn, a cut turn with no words, a request taken back); `terminal-watch.test.ts` (Esc on a prompt, a real wait that
  still calls, Esc before any answer, work that is never settled); `terminal-hook.test.ts` and `services.test.ts` (the
  assistant's own terminal).
- The end-to-end suite in VS Code does not cover it: its fake `claude` would have to write the presence file into the
  service's Claude config folder, which in that suite is the real one.
