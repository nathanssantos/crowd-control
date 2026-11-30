# ADR-0045: the window in front owns the face

## Context

The owner keeps several VS Code windows open, one per project. The service runs one assistant: one runtime, one status
and one face, shown in every window. Following a project conversation (ADR-0042, ADR-0043) holds one conversation per
folder, and a folder stays held after its window loses focus. The window folder is posted only by the window that gets
focus.

On the owner's machine, the owner typed a prompt by mistake into a Claude Code session of another project, then
cancelled it in the terminal. The held conversation of that folder sent its turn to the assistant like a turn of the
window in front. The face showed the prompt as a line of the person and stayed `thinking`, while the owner talked to
the assistant in the window in front. Claude Code sends no `Stop` hook for a turn the person interrupts, so the turn
never ended in the service.

Four defects sat behind it:

- Every held conversation sent its turn events to the assistant, whatever window was in front.
- Focusing a window whose folder already held a conversation told the assistant nothing. The assistant kept the
  conversation of the window that had focus before: its title, whether it can be typed into, and whether it waits in
  its terminal.
- The turn ids of the conversations were counted per conversation (`terminal-typed-1` in each), so two folders could
  give the assistant the same id.
- A turn ended only on a `Stop` hook, the next prompt or the end of the session. A turn the person interrupted, or one
  that failed on the API side (`StopFailure`), stayed open, and its conversation counted as busy.

## Decision

1. **The folder in front is the one the service last followed for a window.** Following a window folder (on focus, on
   a folder change and when sessions change) makes it the folder in front. Before any window tells its folder, every
   folder counts as in front, as before.
2. **A new turn reaches the face only from the conversation in front.** A typed prompt or a service notice in the
   conversation of another folder is followed there, but the face does not show it. It does not take the status, the
   captions or the microphone.
3. **A turn the face already shows runs to its end.** That is a request spoken to the conversation in front, or a turn
   the face showed while its folder was in front. Its answer still reaches the face after another window comes to the
   front. This matches the rule that the assistant never switches in the middle of a turn.
4. **Coming back to a window shows the turn running there.** When a folder comes to the front and its conversation is in
   the middle of a typed turn, the face shows that turn and then its answer. It does not when the face still follows a
   turn of another folder: then the turn of the folder in front speaks its answer when it ends, as a turn the face did
   not show.
5. **Bringing a folder to the front tells the assistant which conversation it follows,** or that it follows none. This
   happens once per change of folder.
6. **The turn ids of each held conversation are its own** (`project-<n>-typed-<k>`). Stopping a turn reaches the
   conversation that runs it, whatever window is in front.
7. **A turn ends without a word when it was cut short.** That is when its transcript records the person's interrupt (a
   main thread `user` entry whose text starts with `[Request interrupted by user`), when the face's stop reached the
   terminal, or when Claude Code reports the turn failed (`StopFailure`, which now also goes to the conversations the
   service opens). An interrupt the transcript records in a subagent does not end the turn.

## Alternatives set aside

- **One runtime and one status per window.** That is the full model, but it means one microphone, one voice and one set
  of captions per window, while the owner speaks to one window at a time. It is far more than the defect needs.
- **Dropping the turns of other folders for good.** Then coming back to a window whose conversation is working shows it
  idle, and its answer is lost.
- **Cutting the turn the face shows when focus moves.** The owner asked something and moved on, and the answer would be
  lost. The plan already says a switch never happens in the middle of a turn.
- **Ignoring a typed prompt that looks like a shell command (`claude`).** The prompt reached Claude Code and ran there,
  so it is a real turn of that conversation. What was wrong was where it showed, not that it was followed.

## Consequences

- ADR-0042 and ADR-0043 hold: they decide which conversation each folder follows. This decision decides which of the
  held conversations owns the face.
- An interrupt that leaves no trace still keeps the turn open. On 2026-11-30 the cancelled prompt left nothing in the
  transcript after the request and sent no hook, not even the idle notification. That turn ends at the next prompt,
  stop or end of that session, or with the face's stop. With this decision, it only shows on the face when that window
  is in front.
- While the face follows a turn of the folder that lost focus, a request spoken in the window in front is a request
  made during a turn. It is typed ahead into the conversation in front when that one can be typed into, and otherwise
  it waits for the turn to end.

## Note of 2026-11-30, later the same day

Items 2, 3 and 4 changed with [ADR-0046](adr-0046-one-assistant-per-window.md). The owner rejected item 3: a turn kept
the one status after its window lost the front, and its answer showed on the face of the window of another project.
Each window folder now has its own runtime and face. A turn of another folder shows on the face of its own window,
never on the one in front, and coming back to a window shows the state its runtime already has. Only the microphone
follows the window in front, and the voice speaks one runtime at a time. Items 1, 5, 6 and 7 hold.
