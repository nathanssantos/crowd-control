# ADR-0015 — Alerts that call the person

- **Status:** accepted
- **Date:** 25/11/2026

## Context

An agent stopped waiting for an answer is lost time, and the person is almost never looking at the panel at that
moment. The attention box solves it for whoever is on the screen. What is missing is calling whoever is in another
window.

## Decision

1. **The alert comes from the local service,** not from the browser tab. This way the alert goes out even with the
   panel closed.
2. **On macOS, the alert is a sound and a system notification.**
3. **The alert fires when an agent starts waiting for the person:** a permission request, a question, an action
   blocked by automatic mode, the end of a long turn (15 seconds or more) and a session failure. A turn interrupted by
   the person does not alert.
4. **A bell in the header turns the alerts on and off,** with one click. They come on.
5. **The alert text is short and carries no content:** the project's name and what the agent needs. The command and
   the question stay in the panel, because the notification appears even on the lock screen.
6. **The tab shows the count in the title** while there is a pending item.

## What rings

The rule, since 25/11/2026: **everything that enters "Precisa de você" ("Needs you") rings,** if the alerts are on.
Each row has a test.

| What happened | Rings |
|---|---|
| Question, permission request, action blocked by automatic mode | Yes |
| The agent finished a turn of 15 s or more | Yes |
| The agent finished a short turn | No: the person is looking |
| A turn failed, short or long | Yes |
| The session stopped with an error | Yes |
| All accounts at the limit | Yes, once, saying the reason |
| New review, card or loop pending item | Yes, once per new pending item |
| The same list of pending items read again | No |
| The session switched accounts and kept working | No: nobody needs to act |
| A turn the person interrupted | No |
| Newly added account, still without login | No: the person just created it |

## Consequences

- The alert depends on macOS allowing notifications from the process that sends it. The sound does not, and that is
  why the two go out together. The screen has a "Testar aviso" ("Test alert") button.
- Clicking the notification does not open the panel on the right session. That comes with the app shell.
- Outside macOS the service does not alert yet.
- The alert text goes to the system as a separate argument, never inside the script. A project name cannot become a
  command.

## Rejected alternatives

- **Browser notification.** It only works with the tab open and with the site's permission granted.
- **An alert window that takes focus.** It calls more, but it interrupts what the person is typing.
- **Alerting at every end of turn.** A two-second answer does not need a sound.
