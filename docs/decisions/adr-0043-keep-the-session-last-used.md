# ADR-0043: the voice keeps the session last used in the folder

## Context

ADR-0042 attaches the voice to the running VS Code session of the window folder with the newest activity, and a
person's choice holds only until another session there shows newer activity. In the owner's main folder several Claude
Code sessions run at once in VS Code terminals: the main thread and side sessions (other chats, sessions that work in
the background). After a VS Code reload, the service attached a side session, because it had the newest activity. The
owner kept talking as if to the main thread, and the requests went to another conversation. The owner's words: reconnect
to the last session used, or at least show clearly which session is connected.

## Decision

1. **The service remembers the session last used, per folder, across restarts.** "Used" means a person chose it (the
   Sessions view, the conversation route, a conversation the service opened once its session is known) or spoke or
   typed to it through the voice. A session the service attaches by following is remembered too, so the memory never
   points at a session that is gone while another one carries the voice.
2. **Where and how.** One file in the service's data directory, `project-conversation-last-used.json`, readable only by
   the owner (0600), written whole through a temporary file and a rename. It holds no secret and no text of the
   conversation, only the folder, the session id and the time of the last use:

   ```json
   { "version": 1, "folders": [{ "folder": "/dev/shop", "sessionId": "…", "usedAt": "2026-11-29T10:05:00.000Z" }] }
   ```

   A file that cannot be read counts as nothing remembered.
3. **Following picks the remembered session first.** On start, after a reload and whenever sessions change, if the
   remembered session still runs in a VS Code terminal of the folder and did not end, it is the one attached, even when
   another session has newer activity. Only when it is gone does the rule of ADR-0042 apply: the running session with
   the newest activity, which then becomes the remembered one. A session that ended stays skipped, as before.
4. **What can take the voice from the remembered session:** a person's choice, which becomes the new remembered session,
   or a Claude Code session that started in the folder after the remembered one was last used. That is a fresh session,
   most likely started by the owner. Activity in another session, however recent, never moves the voice.
5. **A person's choice of a session holds the same way.** It gives way only to a session started after the choice.
   Choosing the assistant's own conversation (detaching) still holds until a session in the folder shows activity newer
   than the choice, as in ADR-0042, and then the remembered session comes back first.
6. **Which conversation is connected is always visible.** The face's tooltip already shows the title, the model and the
   effort. The VS Code status bar button now carries the title in its tooltip and accessible name ("Conversa ligada:
   …"). No new element.

## Alternatives set aside

- **Following the terminal that has focus in VS Code.** It is the strongest signal of which conversation the owner
  looks at, but the extension does not report the active terminal today. It needs a new message from the extension to
  the service and a match from the terminal's process to the session. It stays open as the next step if the start-time
  rule proves too weak.
- **Counting a prompt typed straight into a terminal as use.** The service sees every prompt, but some are not the
  owner's (scheduled prompts, messages from other sessions). Only the voice and the screen are certain to be the owner.
- **Restoring from the event log.** The log has every attach, but not which session was used, and ADR-0042 already set
  it aside because it brings back sessions that ended. The file is checked against the running sessions before use.
- **Keeping the newest-activity rule and only showing the title better.** The owner asked for the right session first;
  the title alone still lets requests go to the wrong place.

## Consequences

- ADR-0042 items 2 and 3 change as above; items 1 and 4 hold.
- Two sessions working at the same time in one folder no longer swap the voice back and forth.
- A side session started by the owner after the last use takes the voice, which is the case ADR-0042 wanted to keep.
  A side session started by a tool, not by the owner, does the same; the status bar and the face show it.
- The `startedAt` of a session is when the service first saw it. A session the service never saw before, but that ran
  while the service was down, counts as started then.
