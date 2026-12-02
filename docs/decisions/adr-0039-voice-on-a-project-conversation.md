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

## The face's controls follow the attached conversation (01/12/2026)

**Context.** The face showed "Manual" while the attached Claude Code conversation ran in auto mode. The mode button
read the assistant's own `autonomy` setting, which governs the assistant's own tools. With a project conversation
attached, the assistant's tools are not used: Claude Code's own permission mode governs. The service already heard
that mode, but only as a single `terminalPermissionMode`, and only from the prompt and stop hooks.

**Decision.**

1. **The attached conversation carries its own permission mode** (`permissionMode` on the project conversation, next
   to `model` and `effort`). It starts empty for every new attachment, so a mode never leaks from the conversation it
   replaces.
2. **Claude Code → face, three sources, the newest wins:**
   - every hook of the conversation that names `permission_mode`, not only the prompt and the stop: a tool batch, a
     permission request and a notice also update it, so a switch shows during a working turn;
   - the transcript, read every second: Claude Code writes a `permission-mode` entry, and each typed prompt carries
     `permissionMode`;
   - the observed session also renames the attached conversation when its title changes.
3. **The mode button shows the attached conversation's mode, in Claude Code's words** (padrão, aceitar edições,
   plano, automático, sem permissões), with the hand for the first three and the double arrow for automático and sem
   permissões. A mode the screen does not know shows by its raw name; a mode not seen yet says "ainda não lido". The
   status bar of VS Code says the same.
4. **The button is read-only while a conversation is attached** (`aria-disabled`, so its tooltip still shows). Claude
   Code offers no command to set the mode of an open session: only its own key (shift+tab) cycles it, the cycle
   depends on the account's settings, and the transcript does not reliably confirm a switch while the session is idle.
   Typing the key from outside could pass through "sem permissões". The tooltip says where the mode changes. The VS Code command
   that toggles the mode says the same and changes nothing.
5. **Detached, the button is the assistant's own `autonomy` again**, as before.

**Limits.** A switch made while the session is idle reaches the face at the next transcript write or hook: Claude
Code reports no switch at the moment of the key. Model and effort keep their two-way sync (`/model`, `/effort`, or a
restart with flags).

**The mode button was removed (01/12/2026).** The owner removed the mode button from every surface: the compact
circle, the tab, the side panel and the large window. Points 1 to 5 above no longer hold. The project conversation no
longer carries `permissionMode`, the service no longer reads it from the conversation's hooks or transcript, the
scripted `conversation_mode` simulation is gone, and the VS Code status bar no longer names the conversation's mode.
What stays: the single `terminalPermissionMode` from the prompt and stop hooks, as before this section, and the
title that follows the observed session. The assistant's own `autonomy` setting stays. It still changes by voice and
by the VS Code command "Trocar o modo do assistente", and the status bar tooltip still names it.
