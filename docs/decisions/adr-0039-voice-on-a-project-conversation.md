# ADR-0039: the voice on a project conversation, which stays in its terminal

## Context

The owner wants to talk, through the assistant's voice and face, to an ordinary Claude Code session in a project
folder, the same way he types into it today. The plan (`docs/plano-assistente.md`, sections 15 and 15.1) asks for a
decision before the service drives whole Claude Code conversations again, because ADR-0029 item 1 says nothing here
drives Claude Code: the conversation stays in the terminal.

The synchronized conversation built for the assistant's own conversation already types a spoken request into a
terminal the extension opened, follows the answer through `--settings` hooks and the transcript, and speaks it. What
was missing is the same for a conversation that is not the assistant's.

## Decision

1. **A project conversation stays in its terminal.** The service never runs it. It opens `claude` (new, or
   `--resume <id>`) in a terminal of the VS Code window that has the folder, or attaches to one already running.
   What the person says is typed into that terminal; what Claude Code writes is read from the transcript and spoken.
   This keeps ADR-0029 item 1: Claude Code is driven only by keystrokes in a terminal the person can see.
2. **It is ordinary Claude Code.** It loads the person's and the project's `CLAUDE.md`, skills, agents, settings,
   hooks and permission mode. The only addition is a short appended rule for voice: begin with one or two short
   sentences that can be said aloud, in the language of the question; the detail follows on the screen. No
   assistant persona, no assistant tools, no gate: its tools follow Claude Code's own permission mode with the person
   at the keyboard.
3. **Per folder, the voice is attached to one conversation:** the assistant's own (as before) or one project
   conversation of that folder. The choice goes through `GET`/`POST /api/assistant/conversation`, which now also lists
   the folder's sessions (running ones from the observation layer, then the history from the account's transcripts
   folder) and offers a new one. With a project conversation attached, everything said goes to it.
4. **Two ways to follow, decided by what the hooks deliver:**
   - **Opened by the service:** our `--settings` hooks post to `/hooks/project-conversation/<token>`, a token per
     conversation. They are synchronous, so the turn's start, its end and the session id arrive in order.
   - **Already running, not opened by us:** the person's observation hooks already deliver `UserPromptSubmit` with the
     prompt and the transcript path, `Stop` and `SessionEnd`, asynchronously. That is enough to follow it as it runs;
     nothing has to be injected into a project conversation, so it is not reopened.
5. **Typing into a running session** works when it runs in a VS Code terminal of a window with the extension: the
   window finds the terminal by its shell process chain (`type_into_session`, `interrupt_session`). A session in
   another terminal program is followed but cannot be typed into: a spoken request fails with a sentence offering to
   reopen the conversation here (`--resume` in a terminal we open).
6. **Opening a conversation terminal is a command a VS Code window claims** (`open_terminal`, the window elected for
   the folder, a deadline), for the assistant's own conversation and for project conversations. The terminal opens in
   front in VS Code from the native window and by voice, not only from a face embedded in a panel. If no window
   answers within the deadline, the face offers the command to run by hand.

## Alternatives set aside

- **Driving the project conversation through the Agent SDK in the service.** It would reopen ADR-0029 item 1 for every
  project, and each Claude Code permission prompt would need its own path to the face. Kept out of this decision.
- **Reopening every running session with our hooks.** Not needed: the observation hooks already carry the prompt, the
  end and the transcript path. Reopening would cost the person a restart for nothing.
- **Opening the terminal from the `terminal.opened` event in every window.** It works only with an election and gives
  no answer to the face. The command channel already has both.

## Consequences

- The model and effort sync applies to a project conversation the service opened (a change in the face restarts it
  with `--resume` and the new flags). For a running session not opened by us, the thread's values reach the face, but
  a change in the face cannot restart a session that is not ours.
- An attached project conversation is not restored after the service restarts; choosing it again attaches it as a
  running session.
- "cancela" interrupts Claude Code with Escape; "para" silences the voice; "abre a tua conversa" and "fecha" keep
  their meaning for the assistant's own conversation, which is not the one listening while a project conversation is
  attached.
- Not built: showing a spoken request on the face for a few seconds before it is typed into a project conversation
  (section 15.1 marks it as decided). It needs a face control and a runtime delay.
