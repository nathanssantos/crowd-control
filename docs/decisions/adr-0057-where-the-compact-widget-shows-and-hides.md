# ADR-0057: where the compact widget shows and hides, and whose assistant it shows

- **Status:** accepted. The owner answered the eight open questions on 02/12/2026; the answers are built and listed in
  "What changed".
- **Date:** 02/12/2026
- **Builds on:** [ADR-0036](adr-0036-native-helper.md) (the native window),
  [ADR-0045](adr-0045-the-window-in-front-owns-the-face.md) and [ADR-0046](adr-0046-one-assistant-per-window.md) (one
  assistant per window, the front).
- **Amends:** ADR-0036, "in the automated tests the window is invisible ... it never activates the app": one test hook
  now activates the helper (see "The tests").

## Context

The owner asked to check every way the compact widget shows and hides: two VS Code windows in Split View, one window
with two Claude Code terminals of different projects, and the other crossings. Then to check the transitions: start
with the widget shown, and again with it hidden, change one condition, and see that it keeps its visibility and shows
the right assistant.

Nothing wrote down what the widget should do in each case. The rules were spread across the helper, the service and the
extension. This decision writes them down as one matrix, with how each line was proved.

## The rules

1. **One native window for the machine.** The helper has one widget and one large window, never one per VS Code window.
   Its visibility, mode (compact or large), size, position and "always on top" are the same for every VS Code window.
   Hiding it in one window hides it for all of them.
2. **It shows the face in front.** The native page has no `?folder=`, so it shows the face of the folder in front
   (ADR-0046 item 6). The name, the color, the voice and the microphone are the front's.
3. **The front belongs to the VS Code window focused last.** Each window records in its presence file
   (`extension-windows`) when it was last focused and its own front (folders and session). The window that holds the
   front is the focused one or, when no VS Code window has focus, the one focused last. A window that was never focused
   does not hold it.
   - That window claims the front when it gets focus, when its face folder changes (a terminal of another project, a
     session that starts or ends), and once after each new connection to the service. It does so with or without focus:
     the person may be typing in the widget or in another app.
   - Any other window only places its face behind.
   - **A window that holds the front and closes hands it over** to the window focused most recently, with that window's
     own front. With no other window, nothing changes and the widget stays.
   - Focusing another app, a browser or the widget itself moves nothing.
4. **The face folder of a window** is the project of the Claude Code session in its active terminal. Without one, it is
   the first folder of the window. A window without folders uses the projects folder.
5. **Visibility changes only when the person asks.**
   - **To show or hide:** the status bar button of any window, the command "Abrir a cara do assistente", "Esconder" in
     the widget's menu, the close button of the large window. "Abrir no Claude Code" from the menu shows the large window
     when no VS Code window answered.
   - **The button hides only what the person can see.** When the large window is shown but minimized, on another Space,
     covered, or the helper is hidden, the button brings it to the person instead: out of the Dock, onto the Space in
     use, in front. A full-screen large window takes the person to its own Space. The helper reports this as `seen` in
     the window state.
   - **The Dock icon** of the helper (while it is in the large mode) shows the hidden large window again, with the page
     it had.
   - Nothing else touches visibility: not focus, the front, a terminal, a Space, a display, a VS Code window opening or
     closing, VS Code quitting, or the extension reloading.
6. **Without the helper,** the status bar button brings the side bar face to the front instead.
7. **Where the widget is.** It floats on every Space and over full-screen apps, Split View included. Mission Control
   leaves it in place, and `` Cmd+` `` skips it. It moves to the display under the pointer, in the same corner, in four
   cases: the active Space changes, the displays change, it is shown, and **the front changes** (the service sends
   `window.followPerson`). The last one covers a click on a VS Code window on another display with no Space change. A
   position on a display that is gone comes back at the bottom right of the display in use.
8. **The large window** is an ordinary window on one Space. It can go full screen in a Space of its own. While the
   helper is in the large mode, it is in the Dock and in Cmd+Tab.
9. **The keyboard.** A click on the circle gives the widget the keyboard without activating the helper. It keeps it
   until the person clicks elsewhere. Hovering or dragging never takes it.
10. **What survives a restart.** Mode, size, position, "always on top" and glass are kept in the helper's `window.json`.
    **Visibility is kept by the service**, in `assistant-window.json` in its data folder. After the service or the
    helper restarts, or the assistant is turned off and on, the widget comes back shown if it was shown, and stays
    hidden if it was hidden.

## What changed

- **A face created after the native window opened did not know the window existed** (defect). In a VS Code window, or
  a terminal of a project, that came to the front for the first time after the widget opened, the status bar button
  opened the side bar face instead of hiding the widget. With the widget hidden, that window could not bring it back. A
  new runtime now starts with the native window's current state.
- **The owner's decisions of 02/12/2026**, each one built:
  1. The front window closes: the front passes to the VS Code window focused most recently (rule 3).
  2. The window that holds the front changes its terminal's project without focus: the widget and the microphone
     follow, unless another window was focused since (rule 3).
  3. Visibility is remembered across a service or helper restart and the assistant turned off and on (rule 10).
  4. Hiding stays the same for the whole machine (rule 1). No change.
  5. The button brings a large window the person cannot see back to the person, and hides it only when it is on screen
     (rule 5).
  6. Focus on a window of another display without a Space change: the widget moves to that display, in the same
     corner, when the front changes (rule 7).
  7. After VS Code quits, the widget stays. No change.
  8. A click on the Dock icon shows the hidden large window (rule 5).
- **A reload** runs the same goodbye as a close: the reloading window hands the front to the window focused most
  recently. When the reloaded window has focus again, it claims the front back.

## The tests

- **The helper test of ⌘V in the large window depended on which app was in front.** A synthetic press does not do what
  the window server does with a real click: activate the app and make its window key. With Chrome in front, the helper
  never became active, the window never became key, and the page never got the keyboard.
  - In test mode, a `down` of `test.windowPointer` on the large window now activates the helper and makes the window
    key, as a real click does. The answer waits for the window's own `didBecomeKey`.
  - This is the one test hook that activates the helper.
  - With Chrome in front, it passed five runs in a row, and had failed two of two before the change.
- **What the automated tests cannot see.** The real moves (minimized, another Space, the Dock icon, another display)
  need the window server, and the test helper is invisible and never moves. The manual checklist covers those moves.
  The automated tests prove the decisions:
  - `seen` in the state;
  - the status bar toggle by `visible` and `seen`;
  - the Dock path (`test.windowReopen`);
  - `window.followPerson` sent on each change of front, and only then;
  - the front held by the window focused last, and the hand-over.

## The matrix

"Shown" and "hidden" are the widget's visibility. "The front" is the assistant the widget shows. Each line was checked
in one of five ways:

- a service test (`apps/daemon`);
- an extension test (`apps/extension`);
- a helper test (`native/helper`);
- a VS Code proof (`e2e-vscode`);
- reading the code path (R).

What needs the real macOS goes to the manual checklist (M), at the end.

### Static scenarios

| Scenario | Expected | Checked |
|---|---|---|
| One VS Code window | The front is that window's face folder | Service tests of ADR-0046, VS Code proof `assistant.spec.ts` |
| Two windows side by side on one display | The front is the window clicked last; the widget does not move | Service test "coming back to a window…", R, M1 |
| Two windows in Split View | Same as side by side; the widget floats over the Split View Space | R (rules 3 and 7), M2 |
| Each window in its own full-screen Space | The front follows the window of the Space shown, once clicked; the widget is on every Space | R, M3 |
| Windows on two displays | The front is the window clicked last; the widget moves to that display when the front changes | Service test "each change of the window in front moves the native window…", helper placement tests, M4 |
| A window minimized, or VS Code hidden (Cmd+H) | Nothing changes: the front stays with the window focused last | R, M5 |
| The front window closed, another VS Code window gets focus | The front moves to that window | R (focus claims), VS Code proof of two windows in `assistant.spec.ts` |
| The front window closed, focus goes to another app | The front passes to the VS Code window focused most recently | Extension test "a window that holds the front and leaves gives it…", M14 |
| The front window without focus, its terminal's project changes | The widget and the microphone follow that project | Extension test "the focused window, or the one that holds the front without focus, claims it…", M15 |
| VS Code quit | The service and the widget stay; the widget keeps its visibility and the last front | R (`docs/extension.md`: closing VS Code does not stop the service) |
| VS Code reopened | The focused window claims the front; the others place their faces behind; visibility unchanged | R, VS Code proof `packaged.spec.ts` (the service survives) |
| Extension reloaded | The front passes to the window focused most recently, and back once the reloaded window has focus; visibility unchanged | R, M12 |
| One window, two Claude Code terminals of different projects | The front is the project of the active terminal's session | VS Code proof `project-conversation.spec.ts`, service test "one window whose focused terminal moves between two projects…" |
| Split terminal panes | Each pane is a terminal; the focused pane decides | R (`onDidChangeActiveTerminal`), M8 |
| Terminal in the panel or in the editor area | Same rule; focusing a text editor does not change the front | R (ADR-0046 consequences), M8 |
| A Claude Code session in another terminal app | Never the front | R (`runsInTheEditor`), ADR-0046 item 8 |
| A window with no folder | The face of the projects folder | R (`windowAssistantOf`) |
| Widget, large window and side bar face at the same time | Widget or large window show the front; the side bar face shows its own window's folder | R (ADR-0046 item 6) |
| The browser tab `/assistant` | Shows the front, like the widget | R |
| A full-screen app that is not VS Code in front | The widget shows over it; the front does not change | Helper test of the Spaces behavior, M6 |
| Mission Control | The widget stays in place, on every Space | Helper test of the Spaces behavior, M7 |
| A new face (window or terminal) first seen after the widget opened | The status bar button hides and shows the widget | Service test "a window that tells its folder after the native window opened…", VS Code proof "with the native window, the button shows and hides it…", M13 |
| The large window shown but minimized, on another Space or covered | The button brings it to the person; the next click hides it | Extension test "the button brings a shown window the person cannot see back…", service test "the window state says whether the person can see the window…", M11 |
| The large window hidden, the Dock icon clicked | It shows again with its page | Helper test "the Dock brings back the hidden window…", M11 |
| No helper | The button brings the side bar face to the front | VS Code proof `assistant.spec.ts` |

### Transitions

Each transition was checked starting shown and starting hidden. The visibility never changes unless the action is one of
the ways to show or hide in rule 5. The front is as written.

| Before → action | Expected front after | Checked |
|---|---|---|
| Enter or leave Split View | The window clicked last | R, M2 |
| Enter or leave a window's full screen | The window that has focus | R, M3 |
| Open, focus or close another VS Code window | The focused window; closing the front window hands it to the window focused most recently | VS Code proof of two windows, extension tests, M14 |
| Move a VS Code window to another Space or display | Unchanged; the widget moves to the pointer's display on the Space change or the next change of front | Helper placement tests, service test, M4 |
| Open a second or third Claude Code terminal | The project of the new session, once it starts, even without focus in the window that holds the front | VS Code proof `project-conversation.spec.ts` (third and fourth terminals), extension test, M15 |
| Close the terminal of the front session | The window's folder, or the next active terminal's session | R (`changesTheFocus`) |
| Switch focus between terminals | The project of the active terminal, after 150 ms | VS Code proof `project-conversation.spec.ts` |
| Move a terminal between panel and editor area, split or unsplit | The terminal that stays active | R, M8 |
| Reload the window or the extension | Handed to the window focused most recently, then back once the reloaded window has focus | R, M12 |
| Compact → large → compact (menu, maximize, full screen) | Unchanged | Helper test "a hidden window stays hidden and a shown one stays shown through every change of mode or shape" |
| Larger, smaller, always on top, a new position, clicks pass or not | Unchanged | Same helper test |
| Open or close the side bar face | Unchanged; the native window is not touched | R |
| Hide by the button, the command, "Esconder" or the close button, then change any condition above | Stays hidden; any window's button brings it back, and the Dock icon too in the large mode | Helper tests, service test, VS Code proof |
| Minimize the large window, or move to another Space, then the button | It comes to the person, still shown | Extension and service tests, M11 |
| Display sleep and wake, plug or unplug a display | Unchanged; a widget left off every display comes back at the bottom right of the display in use | Helper placement tests, M9 |
| Space switch (Ctrl+arrows) | Unchanged; the widget follows to the pointer's display | Helper placement tests, M4 |
| Widget holding the keyboard, then another window or Space | It gives the keyboard up; the newly focused VS Code window claims the front | Helper keyboard tests, M10 |
| Service or helper restarted, assistant turned off and on | Shown stays shown, hidden stays hidden; the window that holds the front claims it again | Service test "the native window comes back as the person left it…", M16 |

## The owner's manual checklist

Use two VS Code windows on two projects, A and B, each with Claude Code in a terminal. Do each step twice: first with
the widget shown, then hidden through the status bar button. **After every step, the widget keeps the visibility it
had**, except where the step itself shows or hides it. "Shows A" means the widget has A's name, color and voice.

- **M1. Side by side.** Click A, then B, then A. The widget shows the clicked window's assistant, with no notice and no
  move.
- **M2. Split View.** Put A and B in Split View. The widget floats over both. Clicking each side changes the assistant.
  Leave Split View: nothing else changes.
- **M3. Full screen per window.** Put A and B each in full screen. Switch with Ctrl+arrows. The widget is on each Space
  and shows the window of that Space once you click inside it.
- **M4. Two displays.** A on one display, B on the other. Switch Spaces with Ctrl+arrows with the pointer on B's
  display: the widget moves to that display, in the same corner. Then click A, on the other display, with no Space
  switch: the widget moves to A's display and shows A.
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
- **M11. The large window.**
  - Maximize from the menu, then full screen, then compact.
  - Open the large window and minimize it. One click on the status bar brings it back; the next click hides it.
  - Open it, switch to another Space, click the status bar: it comes to the Space you are on.
  - Close it with its button, then click the helper's Dock icon: it shows again with the same page.
- **M12. Reload.** With A in front, reload A (Developer: Reload Window). While it reloads, the widget shows B. Once A is
  back with focus, the widget shows A again.
- **M13. A window first seen after the widget opened.** With the widget shown, open a third VS Code window on a project
  never opened today. Its status bar button hides the widget, and shows it again.
- **M14. Closing the front window.** Put B on another Space. Click A, then close A (Cmd+Shift+W). macOS shows another app
  on this Space. The widget shows B.
- **M15. A terminal changing while you are elsewhere.** Click A, then click a browser. In A, a new Claude Code session of
  project C starts (or the running session of A ends). The widget shows C without a click on A.
- **M16. Restart.** With the widget shown, quit and start the service again, or turn the assistant off and on: the
  widget comes back shown. Hide it and do the same: it stays hidden.
