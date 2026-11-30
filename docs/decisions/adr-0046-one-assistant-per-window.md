# ADR-0046: one assistant per window, one microphone for all

## Context

The owner runs one VS Code window per project, each with its own assistant attached to that project's Claude Code
conversation. After ADR-0045, the service still ran one assistant: one runtime, one status and one set of captions,
shown in every window. On 2026-11-30 (events 10829–10880 of the event store), the owner spoke in one window, moved to a
window of another project, and the turn of the first kept the only status `thinking`. Its answer then showed on the
face of the second window. That was ADR-0045 item 3, "a turn the face already shows runs to its end".

The owner's words: "The assistants must not be synchronized when run at the same time. Only ONE microphone may work at
a time (a request must never go to two). Apart from that they must work individually."

## Decision

1. **One runtime per window folder.** The service keeps one assistant runtime for each folder a window told
   (`POST /api/assistant/window-assistant`). The first runtime exists before any window speaks, and becomes the
   runtime of the first folder told. A window without folders uses the runtime of the projects folder. Each runtime has
   its own turn, state, captions, pending request and project conversation, and speaks with the voice of its own
   project (ADR-0044). Nothing moves between runtimes when the focus moves.
2. **One microphone, owned by the window in front.** Only the runtime of the folder in front owns the microphone: it
   alone receives what the voice hears (wake phrase, speech, utterances, push to talk, levels) and alone sends commands
   that drive the microphone. A runtime that does not own it never listens: wake listening, the call and holding are
   off, its microphone counts as closed, and talking or dictating to it is refused. When a window comes to the front,
   the runtime that had the microphone stops listening without cutting its turn or its speech, and the runtime of the
   new folder takes the microphone. A call that was on goes on in the window in front.
3. **One voice, one speech at a time.** The speech of every runtime goes through one queue. A runtime that starts to
   speak holds the voice until all its speech ends, and the speech of another runtime waits for that. A background
   answer is spoken, in its project's voice, after the speech in progress. Stopping the speech of one runtime drops only
   its own speech: it stops the voice only when that runtime is the one speaking. A problem of the microphone (no sound,
   no permission, taken by another app) reaches every runtime, since the microphone is one.
4. **Each turn reaches the runtime of its folder.** A turn of a project conversation (typed, spoken, or a service
   notice typed into it) goes to the runtime of that conversation's folder, whatever window is in front. A request spoken
   to a runtime goes to its project conversation, or to the root conversation when it has none. The root conversation
   answers each request to the runtime that sent it. A root turn nobody sent through a runtime, like a "Precisa de você"
   notice, goes to the runtime in front, and stays there until it ends.
5. **The view keeps one face per window.** The status, the captions and the project voice of each runtime are recorded
   with its folder (`folder` in `assistant.status_changed`, `assistant.caption` and `assistant.project_voice_changed`).
   The view keeps them in `windows`, keyed by folder. `assistant.front_window_changed` says which folder is in front,
   and the parts of the view without a folder (`status`, `captions`, `projectVoice`) always show the face in front. The
   service records `assistant.front_window_changed` with `null` when it starts, which empties `windows`.
6. **Each face selects its window.** The extension loads the face with `?folder=<pasta da janela>`, and its status bar
   reads the same face. A face with a folder shows only the face of that folder, and a folder whose runtime does not
   exist yet shows the face at rest. A face without a folder (a browser tab, the native window of the helper) shows the
   face in front, so the native window follows the focused window.
7. **The controls of a face act on its window.** The stop, the interrupt and the pending request carry the face folder,
   and act on that runtime only. Talking and dictating go to the runtime that owns the microphone.

## Alternatives set aside

- **One runtime with the state of the other folders kept beside it.** It keeps one microphone and one queue for free,
  but a turn would have to move out of the runtime when its window leaves the front and back in when it returns, with
  its speech, captions and held text. That moving is where the defect of ADR-0045 lived.
- **Cutting the turn of the window that leaves the front.** The owner asked and moved on; the answer would be lost.
- **Speaking background answers in the voice of the window in front, or not at all.** The owner chose to hear them, in
  the voice of their project.
- **Letting the speech of two runtimes interleave in the pipeline.** Sentences of two projects would alternate, and a
  stop of one would cut the other.

## Consequences

- ADR-0045 item 3 no longer holds: a turn stays on the face of its own window. Items 2 and 4 change: a turn of another
  folder is no longer hidden, it shows on the face of its own window, and coming back to a window shows the state its
  runtime already has. Items 1, 5, 6 and 7 hold.
- A change of assistant between windows (`assistant.window_assistant_changed`) is announced at once when the runtime in
  front is not in the middle of a turn, even while the window that lost the front still has one.
- While a runtime waits for the voice, its face already says "Falando" ("Speaking").
- The VS Code Sessions view of each window marks the session attached to the face of its own folder, and the one of
  the face in front when the window has no folder.
- The live diagnostic log (`pnpm assistant:live`) follows only the face in front: it drops the events of another
  folder, and takes the status of a folder when it comes to the front.
