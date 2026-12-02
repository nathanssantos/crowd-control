# ADR-0057: where the compact widget shows and hides, and whose assistant it shows

- **Status:** accepted for what the code already does and the one defect fixed here. The open questions at the end are
  for the owner.
- **Date:** 02/12/2026
- **Builds on:** [ADR-0036](adr-0036-native-helper.md) (the native window),
  [ADR-0045](adr-0045-the-window-in-front-owns-the-face.md) and [ADR-0046](adr-0046-one-assistant-per-window.md) (one
  assistant per window, the front).

## Context

The owner asked to check every way the compact widget shows and hides: two VS Code windows in Split View, one window
with two Claude Code terminals of different projects, and the other crossings. Then to check the transitions: start
with the widget shown, and again with it hidden, change one condition, and see that it keeps its visibility and shows
the right assistant.

Nothing wrote down what the widget should do in each case. The rules were spread across the helper, the service and the
extension. This decision writes them down as one matrix, records what was proved and how, and lists what is still a
product question.

## The rules the code follows

1. **One native window for the machine.** The helper has one widget and one large window, never one per VS Code window.
   Its visibility, mode (compact or large), size, position and "always on top" are the same for every VS Code window.
2. **It shows the face in front.** The native page has no `?folder=`, so it shows the face of the folder in front
   (ADR-0046 item 6). The name, the color, the voice and the microphone are the front's.
3. **Only a focused VS Code window moves the front.** A window claims the front when it gets focus, when its face folder
   changes while it has focus, and once after each new connection to the service while it has focus. A window without
   focus only places its face behind. Focusing another app, a browser or the widget itself moves nothing.
4. **The face folder of a window** is the project of the Claude Code session in its active terminal. Without one, it is
   the first folder of the window. A window without folders uses the projects folder.
5. **Visibility changes only when the person asks.** It changes with the status bar button of any window, the command
   "Abrir a cara do assistente", "Esconder" in the widget's menu and the close button of the large window. "Abrir no
   Claude Code" from the menu shows the large window when no VS Code window answered. Nothing else touches it: not
   focus, the front, a terminal, a Space, a display, a VS Code window opening or closing, VS Code quitting or the
   extension reloading.
6. **Without the helper,** the status bar button brings the side bar face to the front instead.
7. **Where the widget is.** It floats on every Space and over full-screen apps, Split View included. Mission Control
   leaves it in place and `` Cmd+` `` skips it. When the active Space changes, when the displays change and each time it
   is shown, it moves to the display under the pointer, in the same corner. A position on a display that is gone comes
   back at the bottom right of the display in use.
8. **The large window** is an ordinary window on one Space. It can go full screen in a Space of its own. While the
   helper is in the large mode, it is in the Dock and in Cmd+Tab.
9. **The keyboard.** A click on the circle gives the widget the keyboard without activating the helper. It keeps it
   until the person clicks elsewhere. Hovering or dragging never takes it.
10. **What survives.** Mode, size, position, "always on top" and glass are kept in `window.json`. Visibility is not: after
    the service or the helper restarts, or the assistant is turned off and on, the widget starts hidden.

## The defect fixed

**A face created after the native window opened did not know the window existed.** Each window folder has its own
runtime (ADR-0046), and each runtime keeps its own copy of the native window's state. A runtime created after the helper
reported its window started with "no window" until the next change of the native window. The status bar button reads
that copy. So in a VS Code window, or a terminal of a project, that came to the front for the first time after the
widget opened, the button opened the side bar face instead of hiding the widget. With the widget hidden, that window
could not bring it back. The widget page of that front also read "no window".

Now a new runtime starts with the native window's current state. Proved by the service test "a window that tells its
folder after the native window opened knows the window is there and shown, in front and behind" (fails without the
fix) and by the VS Code proof "with the native window, the button shows and hides it while the front is a terminal of a
project first seen after the window came".

## The matrix

"Shown" and "hidden" are the widget's visibility. "The front" is the assistant the widget shows. Each line was checked
in one of four ways: a service test (`apps/daemon`), a helper test (`native/helper`), a VS Code proof (`e2e-vscode`),
or reading the code path (R). What needs the real macOS goes to the manual checklist (M), at the end.

### Static scenarios

| Scenario | Expected | Checked |
|---|---|---|
| One VS Code window | The front is that window's face folder | Service tests of ADR-0046, VS Code proof `assistant.spec.ts` |
| Two windows side by side on one display | The front is the window clicked last; the widget does not move | Service test "coming back to a window…", R, M1 |
| Two windows in Split View | Same as side by side; the widget floats over the Split View Space | R (rules 3 and 7), M2 |
| Each window in its own full-screen Space | The front follows the window of the Space shown; the widget is on every Space | R, M3 |
| Windows on two displays | The front is the window clicked last; the widget sits on the display of the pointer after a Space or display change | Helper placement tests, M4; see question 6 |
| A window minimized, or VS Code hidden (Cmd+H) | Nothing changes: the front stays with the last focused window | R (only focus moves the front), M5 |
| The front window closed, another VS Code window gets focus | The front moves to that window | R (focus claims), VS Code proof of two windows in `assistant.spec.ts` |
| The front window closed, focus goes to another app | The widget keeps the closed window's assistant | R; see question 1 |
| VS Code quit | The service and the widget stay; the widget keeps its visibility and the last front | R (`docs/extension.md`: closing VS Code does not stop the service); see question 7 |
| VS Code reopened | The focused window claims the front; the others place their faces behind; visibility unchanged | R, VS Code proof `packaged.spec.ts` (service survives) |
| Extension reloaded | The window claims the front again if it has focus; visibility unchanged | R (`tellsTheServiceNow` after the new connection) |
| One window, two Claude Code terminals of different projects | The front is the project of the active terminal's session | VS Code proof `project-conversation.spec.ts`, service test "one window whose focused terminal moves between two projects…" |
| Split terminal panes | Each pane is a terminal; the focused pane decides | R (`onDidChangeActiveTerminal`), M8 |
| Terminal in the panel or in the editor area | Same rule; focusing a text editor does not change the front | R (ADR-0046 consequences), M8 |
| A Claude Code session in another terminal app | Never the front | R (`runsInTheEditor`), ADR-0046 item 8 |
| A window with no folder | The face of the projects folder | R (`windowAssistantOf`) |
| Widget, large window and side bar face at the same time | Widget or large window show the front; the side bar face shows its own window's folder | R (ADR-0046 item 6) |
| The browser tab `/assistant` | Shows the front, like the widget | R |
| A full-screen app that is not VS Code in front | The widget shows over it; the front does not change | Helper test of the Spaces behavior, M6 |
| Mission Control | The widget stays in place, on every Space | Helper test of the Spaces behavior, M7 |
| A new face (window or terminal) first seen after the widget opened | The status bar button hides and shows the widget | Fixed here; service test and VS Code proof above |
| No helper | The button brings the side bar face to the front | VS Code proof `assistant.spec.ts` |

### Transitions

Each transition was checked starting shown and starting hidden. The expected result is always the same: **the
visibility does not change**, and the front is as written.

| Before → action | Expected front after | Checked |
|---|---|---|
| Enter or leave Split View | The window clicked last | R (rule 5), M2 |
| Enter or leave a window's full screen | The window that has focus | R, M3 |
| Open, focus or close another VS Code window | The focused window; closing changes nothing until another window gets focus | VS Code proof of two windows, R |
| Move a VS Code window to another Space or display | Unchanged; the widget goes to the pointer's display on the Space change | Helper placement tests, M4 |
| Open a second or third Claude Code terminal | The project of the new session, once it starts | VS Code proof `project-conversation.spec.ts` (third and fourth terminals) |
| Close the terminal of the front session | The window's folder, or the next active terminal's session | R (`changesTheFocus`) |
| Switch focus between terminals | The project of the active terminal, after 150 ms | VS Code proof `project-conversation.spec.ts` |
| Move a terminal between panel and editor area, split or unsplit | The terminal that stays active | R, M8 |
| Reload the window or the extension | The reloaded window, if focused | R |
| Compact → large → compact (menu, maximize, full screen) | Unchanged | Helper test "a hidden window stays hidden and a shown one stays shown through every change of mode or shape" |
| Larger, smaller, always on top, a new position, clicks pass or not | Unchanged | Same helper test |
| Open or close the side bar face | Unchanged; the native window is not touched | R |
| Hide by the button, the command, "Esconder" or the close button, then change any condition above | Stays hidden; any window's button brings it back | Helper test, service test, VS Code proof |
| Display sleep and wake, plug or unplug a display | Unchanged; a widget left off every display comes back at the bottom right of the display in use | Helper placement tests, M9 |
| Space switch (Ctrl+arrows) | Unchanged; the widget follows to the pointer's display | Helper placement tests, M4 |
| Widget holding the keyboard, then another window or Space | It gives the keyboard up; the newly focused VS Code window claims the front | Helper keyboard tests, M10 |
| Service or helper restarted, assistant turned off and on | Starts hidden; the front is claimed again by the focused window | R; see question 3 |

## Open questions for the owner

Each has options, the recommended one first. None changed in the code.

1. **The front window closes and focus goes to another app.** Today the widget keeps the closed window's assistant until
   a VS Code window gets focus. (a) Give the front to the VS Code window focused most recently. (b) Keep it as it is.
   (c) Hide the widget when no VS Code window is left.
2. **The front window without focus changes its terminal's project.** This happens while the person types in the widget
   or works in another app. Today that window's side bar and status bar follow the new project. The widget and the
   microphone stay on the old one until the window gets focus again. (a) The window that last held the front claims
   it again, unless another window claimed it since. (b) Keep it as it is.
3. **Visibility after a restart.** Today the widget starts hidden after the service or the helper restarts, or after the
   assistant is turned off and on. (a) Remember whether it was shown and show it again. (b) Keep it hidden.
4. **Hiding is for every window.** Today hiding in one window hides the widget for all of them. (a) Keep one visibility
   for the machine. (b) Hide it only while the window that hid it is in front.
5. **The large window is minimized or on another Space.** Today the button hides it, and a second click brings it back.
   (a) The button brings it to the person when it cannot be seen, and hides it only when it is on screen. (b) Keep it.
6. **Focus moves to a window on another display without a Space change.** The widget moves only on a Space change, a
   display change or when shown. Whether macOS counts that click as a Space change is checked in M4. (a) Also move it
   to the pointer's display when the front changes. (b) Keep it.
7. **After VS Code quits.** The service keeps running, so the widget stays with the last assistant. (a) Keep it, since
   the voice still works. (b) Hide it when the last VS Code window closes.
8. **The large window hidden.** The helper stays in the Dock and in Cmd+Tab, and clicking its Dock icon does nothing.
   (a) A click on the Dock icon shows the window. (b) Leave the Dock while hidden. (c) Keep it.

## The owner's manual checklist

Use two VS Code windows on two projects, A and B, each with Claude Code in a terminal. Do each step twice: first with
the widget shown, then hidden through the status bar button. **After every step, the widget keeps the visibility it
had.** "Shows A" means the widget has A's name, color and voice.

- **M1. Side by side.** Click A, then B, then A. The widget shows the clicked window's assistant, with no notice and no
  move.
- **M2. Split View.** Put A and B in Split View. The widget floats over both. Clicking each side changes the assistant.
  Leave Split View: nothing else changes.
- **M3. Full screen per window.** Put A and B each in full screen. Switch with Ctrl+arrows. The widget is on each Space
  and shows the window of that Space once you click inside it.
- **M4. Two displays.** A on one display, B on the other. Put the pointer on B's display and switch Spaces there with
  Ctrl+arrows: the widget moves to that display, in the same corner. Then click B without a Space switch, and note
  whether the widget moves (question 6).
- **M5. Minimize and hide.** Minimize A, then hide VS Code with Cmd+H. The widget keeps the last assistant. Come back:
  the window you click claims it.
- **M6. Another app in full screen.** Put a browser in full screen. The widget shows over it.
- **M7. Mission Control.** Open it. The widget stays where it is and is not one of the windows to pick.
- **M8. Terminals.** In A, open a terminal of project C, split it, move a terminal to the editor area. The widget follows
  the project of the terminal you focus, and focusing a text editor changes nothing. Close C's terminal: it goes back to
  A.
- **M9. Displays.** Let the display sleep and wake it. Unplug the display where the widget is: it comes back on the
  other one, at the bottom right. Plug it back.
- **M10. Keyboard.** Click the circle, paste an image (Cmd+V), then click B or switch Spaces. The typing goes to B, not
  to the widget.
- **M11. The large window.** Maximize from the menu, then full screen, then compact. Then close the large window with
  its button and show it again with the status bar. Minimize it and click the status bar (question 5).
- **M12. VS Code quit.** Quit VS Code. The widget stays. Reopen: the window you click claims it.
- **M13. A window first seen after the widget opened.** With the widget shown, open a third VS Code window on a project
  never opened today. Its status bar button hides the widget, and shows it again.
