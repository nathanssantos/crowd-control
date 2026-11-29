# Interface design

The screens are work tools, opened beside the terminal. They need to be beautiful the way a good tool is: calm,
legible and with each thing at its own weight. This document fixes the design choices, so the screens stay coherent as
they grow.

What is native to VS Code (status bar, lists, notices, terminals) follows VS Code's design, not this one.

## The frame

Each screen opens on its own, in a browser or in a VS Code panel. The frame is only the screen title and the content.
There is no sidebar, header or menu. Above the content, only when they apply, show the "sem conexão com o serviço" ("no
connection to the service") strip and the "o painel foi atualizado" ("the panel was updated") strip. The screen list, at
`/`, leads to each one through plain links.

## Typography

| Use | Font |
|---|---|
| Interface and text | Geist |
| Commands, paths, code and identifiers | Geist Mono |

- Both are variable, have a free license (OFL) and were designed for each other, for dev tools.
- They come embedded, through the `@fontsource-variable/geist` and `@fontsource-variable/geist-mono` packages. The
  screens do not fetch fonts from an outside server: they work without internet and load nothing external.
- No component names a font family. All of them read the `--font-sans` and `--font-mono` tokens.

| Size | Where |
|---|---|
| 12 | Labels and metadata |
| 13 | Secondary text and dense rows |
| 14 | Interface default |
| 16 | Section title |
| 20 | Page title |

- Weights: 400 for text, 500 for labels and buttons, 600 for titles.
- Every number that changes or is compared uses fixed-width digits: usage, counters, times.

## Icons

- **A single family: Phosphor** (`@phosphor-icons/react`, MIT license). No icon comes from another family, and the lint
  refuses the import.
- **The screens take the icons from `packages/ui`,** with a concept name: loop icon, step icon, connection icon. A
  concept has one icon, used the same way on every screen.
- **The family's weights give the hierarchy:**

| Weight | Where |
|---|---|
| Regular | The interface in general |
| Fill | What is on or selected: the active tab, the "esperando você" ("waiting for you") state |
| Bold | Icons from 12 to 14 px, so they do not get thin |
| Duotone | Empty states, from 32 to 40 px |

- Fixed sizes: 16 in dense rows, 18 in buttons, 20 in titles.
- The icon inherits the text color. A decorative icon stays out of screen reading. An icon-only button has its own name.

## Color and depth

- **The dark theme is the default.** The theme comes from the address (`?theme=dark` or `?theme=light`), which VS Code
  fills with its own. Without the parameter, what was stored in the browser applies. The dark theme has layers, and is
  never pure black: base, surface, raised and overlay. The light theme is designed with the same care.
- **A single accent,** for the main action, focus and selection.
- **The state color is semantic,** and always comes with an icon and text:

| State | Color |
|---|---|
| Running | The accent |
| **Waiting for you** | **Amber. Amber is used for nothing else in the interface** |
| Stopped or pending | Neutral |
| Done | Green |
| Failed or blocked | Red |
| Skipped or interrupted | Faded gray |

- **Depth through tone and space, not boxes.** Each region has at most one level of visible border. Nested content
  gets a rail on the left and a lightly tinted background, instead of another frame.
- **Shadow only on what floats:** dialog, menu and tooltip.
- **Measured contrast:** text, including secondary text, at 4.5 to 1 or more. Borders and icons at 3 to 1 or more.
  It applies in both themes.

## The weight of each thing

- **What waits for you is the strongest thing on the screen,** wherever it shows: the loop paused with a question, the
  blocking question. It never looks like an ordinary card.
- **In the loop graph,** the running item and the one that can start stand out. The rest stays quiet.
- **The steps of a wizard** read as a checklist joined by a line, and the first missing one opens on its own.
- **The command the person will run** shows whole, in a mono font, with the copy button.

## Finish

- 4 px spacing grid. Everything on a line shares the same baseline.
- **One height scale for the controls.** Button, selector, field, icon button and segmented choice follow the same one:

| Size | Height | Where |
|---|---|---|
| Small | 32 px | Dense rows: a loop's header, the actions of a list row |
| Normal | 36 px | The rest: forms, dialog footer, bars with a segmented choice |
| Touch | 44 px | Every control, on a narrow screen or with a finger |

- **A row has a single size.** Controls side by side have the same height. The segmented choice and the field only exist
  in the normal size: whatever shares the row with them is normal too.
- **The control says what it chooses inside it** ("Modo · equilibrado", "Mode · balanced"), when the label beside it
  would only repeat the space.
- Every control has the hover, pressed, visible focus and disabled states.
- **A target of at least 24 px,** even for a small text link outside a sentence.
- **Nothing scrolls sideways at 320 px.**
- Short motion with a reason (150 to 200 ms), and none when the person asked for less motion.
- A long path or command wraps the line or is cut, with the whole value in a tooltip. A code block scrolls inside
  itself.
- Empty state: an icon, a sentence, an action. Loading: skeleton lines.
- No emoji, no decorative gradient, no frosted glass, no shadow on a flat card.

## Responsive

The screens work on a phone (390 px), tablet (768 px) and desktop (1280 px or more), with no horizontal page scroll. A
narrow VS Code panel behaves like the narrow screen. On a narrow screen, touch targets are at least 44 px, and the loop
graph becomes a list.

## How to check

Every screen change is checked by looking: captures at the three widths and in both themes, opened and reviewed against
this document. Contrast and font are measured in the browser, not by eye.
