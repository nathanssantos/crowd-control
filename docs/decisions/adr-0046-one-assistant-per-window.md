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
8. **The focused terminal's session can be the front within a window** (amended on 2026-11-30). One VS Code window
   may hold terminals of several projects, for example a Claude Code session started in another project's folder. The
   window's front folder is the folder of the Claude Code session that runs in its active terminal (the folder of its
   registered project, so a session started inside a project shares that project's face), and the window's own first
   folder when the active terminal runs none. The extension finds the session by the process chain of the
   session (`pid` of `terminal.session_seen`) reaching the terminal's shell, read from one process table per decision.
   A session without a known process falls back to the terminal's folder. A session outside the editor never counts.
   The window tells the service `POST /api/assistant/window-assistant` with that folder and `sessionId`, so the change
   of front is the same as a change of window: one microphone, the runtime of that folder takes it, and every rule
   above holds. The service attaches that very session as the project conversation of its folder, by its id, as a
   choice that holds against newer activity in the folder. It never opens a terminal for it: a session that no longer
   runs, or runs outside VS Code, leaves the folder followed as before. A conversation the service opened and that is
   still waiting to learn its session is not replaced. The face of the window (`?folder=`), its status bar and its
   stop button follow the same folder. The decision waits 150 ms for the focus to settle and tells the service only
   when the session changes, so switching tabs quickly never moves the microphone back and forth. It is decided again
   when a new session appears (a `claude` started in the active terminal) and when the focused session closes.

## Alternatives set aside

- **One runtime with the state of the other folders kept beside it.** It keeps one microphone and one queue for free,
  but a turn would have to move out of the runtime when its window leaves the front and back in when it returns, with
  its speech, captions and held text. That moving is where the defect of ADR-0045 lived.
- **Cutting the turn of the window that leaves the front.** The owner asked and moved on; the answer would be lost.
- **Speaking background answers in the voice of the window in front, or not at all.** The owner chose to hear them, in
  the voice of their project.
- **Letting the speech of two runtimes interleave in the pipeline.** Sentences of two projects would alternate, and a
  stop of one would cut the other.
- **The terminal's folder instead of its session.** A plain shell that `cd`ed into another project would take the
  front with no conversation to speak to, and a shell in the window's folder would take the session of another
  terminal. Matching by process ties the front to the conversation that terminal really runs.
- **Asking the service to choose the session in a second request.** Another window could claim the front between the
  two requests, and the session would be attached to the wrong folder. The session travels with the front.

## Consequences

- ADR-0045 item 3 no longer holds: a turn stays on the face of its own window. Items 2 and 4 change: a turn of another
  folder is no longer hidden, it shows on the face of its own window, and coming back to a window shows the state its
  runtime already has. Items 1, 5, 6 and 7 hold.
- No notice says the assistant changed (amended on 2026-11-30). A change of front, between windows or between two
  terminals of one window, changes the name, the color and the voice on the faces, and nothing else announces it: no
  VS Code notification and no banner on any face. The event `assistant.window_assistant_changed` is no longer
  recorded, and rows of it left in the event store are skipped when read. `POST /api/assistant/window-assistant` no
  longer takes `windowId`, which only served that notice.
- While a runtime waits for the voice, its face already says "Falando" ("Speaking").
- The VS Code Sessions view of each window marks the session attached to the face of its own folder, and the one of
  the face in front when the window has no folder. When the front follows a terminal of another project, it marks the
  session attached to that project's face.
- The live diagnostic log (`pnpm assistant:live`) follows only the face in front: it drops the events of another
  folder, and takes the status of a folder when it comes to the front.
- Focusing the editor does not change the front. VS Code exposes no terminal focus, only the active terminal, which
  stays the tab shown in the panel. The panel still shows that conversation, so the front stays with it until another
  terminal becomes active. A terminal without a Claude Code session gives the front back to the window's folder.
- Item 6 now reads "the face selects the window's front folder": the extension reloads its face when that folder
  changes. A window behind, on load, places the face of that folder behind.
