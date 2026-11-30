# ADR-0042: the voice follows the live project conversation of the window folder

## Context

ADR-0039 item 3 attaches the voice to a project conversation only when the person chooses one, and its consequences
say an attached conversation is not restored after the service restarts. On the owner's machine, the service started
with nothing attached, a VS Code reload ended the session and nothing attached again, and the owner chose the same
conversation four times in a row, each choice recording a detach and an attach. The owner's words: when the assistant
loads it must already be on the current Claude Code conversation, and change along when the conversation changes.

## Decision

1. **The service follows the window folder's live conversation with no click.** On start, when a window tells its
   folders, and whenever a session is seen or closes, it attaches the running Claude Code session of the window folder
   that runs in a VS Code terminal, is alive and has the newest activity. A session in another terminal program or from
   the history is never attached by following.
2. **It changes along.** A newer session in that folder, or another running one with newer activity than the attached
   one, becomes the attached one. When the attached session ends, the next running one is attached, or nothing. A
   session that ended is not attached again until it shows activity newer than its end.
3. **A person's choice holds** (the Sessions view, the conversation route, or choosing the assistant's own
   conversation): following stops for that folder until another running session there shows activity newer than the
   moment of the choice. A conversation the service is still opening is never replaced while it waits for its session.
4. **No churn.** Attaching the conversation already attached, by following or by a choice, records nothing and keeps
   the same follower.

## Alternatives set aside

- **Restoring the last attached conversation from the event log on start.** It brings back a session that may have
  ended, and still misses a conversation started while the service was down.
- **Following only on an explicit "follow" switch.** The owner asked for no click; a switch is new UI.
- **Letting a choice hold for good.** Then a new conversation in the folder would need a click again, which is the
  defect this decision removes.

## Consequences

- ADR-0039 item 3 still holds for the choice itself; this decision adds the default when nobody chose.
- The ADR-0039 consequence "not restored after the service restarts" no longer holds: on start, the newest live
  session of the window folder is attached.
- Two sessions working at the same time in one folder swap the attachment each time the other shows newer activity.

## Note of 2026-11-29

Items 2 and 3 changed with [ADR-0043](adr-0043-keep-the-session-last-used.md). With several sessions running in one
folder, "newest activity" handed the voice to a side session after a VS Code reload, and the owner spoke to the wrong
conversation. The service now remembers the session last used per folder and keeps it while it runs. Newer activity in
another session no longer moves the voice; a session started after the last use still does. Items 1 and 4 hold.

## Note of 2026-11-30

With several VS Code windows, each folder keeps the conversation it follows, and each window folder has its own face
([ADR-0045](adr-0045-the-window-in-front-owns-the-face.md), [ADR-0046](adr-0046-one-assistant-per-window.md)). This
decision still picks the conversation of each folder.
