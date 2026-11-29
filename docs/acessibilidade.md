# Accessibility

The target is WCAG 2.2, level AA, on every screen. The first audit was on 25/11/2026, on the old panel. On
27/11/2026, with the screens that remained ([ADR-0029](decisions/adr-0029-extensao-do-vscode.md)), the sweep and the
keyboard proofs were redone, and they pass with no defect.

The status bar and the extension's lists are VS Code's own components. Each list item has a complete accessible name
([`extensao.md`](extensao.md)).

## How the audit is done

- **Automatic sweep:** axe-core 4.14, through `@axe-core/playwright`, with the WCAG 2.0, 2.1 and 2.2 rules, levels
  A and AA. Each screen is swept in the light and dark themes, through the `?theme=` parameter, at 1280 and 390 px wide,
  after the animations end.
- **Keyboard:** a menu and a dialog are opened by keyboard. Focus goes in, Tab does not leave, Escape closes and focus
  returns to the button that opened it.
- **Reflow:** at 320 px wide, which is the 1280 px screen at 400% zoom, no screen scrolls sideways.

## Screens covered

| Screen | Sweep | Keyboard and reflow |
|---|---|---|
| Screen list | No defect | No defect |
| Accounts and settings | No defect | No defect |
| Machine setup, with the Claude Code step open | No defect | No defect |
| Terminal sessions (the observation hooks) | No defect | No defect |
| Loops and the loop page, with the mode menu and the finish dialog | No defect | No defect |
| Project setup, with the terminal steps open and the Conexões tab | No defect | No defect |
| Adapter and the file review | No defect | No defect |

## Defects fixed

These come from the 25/11/2026 audit and stay fixed on the screens that remained:

| Defect | Criterion | Fix |
|---|---|---|
| The React Flow credit, in the corner of the graph, had a contrast of 4.3:1 | 1.4.3 | The color and background come from the `ink-muted` and `surface` tokens |
| The report link, on each loop in the list, was 16 px tall | 2.5.8 | The link is at least 24 px |
| A flow step only said its title and state. The detail, how many steps it has inside and the "suposto" ("assumed") did not reach the screen reader | 1.3.1 | Those three become the button's description |
| At 320 px wide, a loop's title in the list broke mid-word, squeezed by the state beside it | 1.4.10 | The state drops to the line below when the title does not fit |

## What was accepted, and why

- **A card that is a button, named by its title.** axe asks that all the visible text of a button be in its name
  (`label-content-name-mismatch`). The loop graph step is a large button, with several lines. Criterion 2.5.3 asks
  that the name contain the visible label, and the label is the title. The name starts with the title, and the rest of
  the lines goes in the description. A test checks that these buttons have a description.

## What was not checked

- A real screen reader (VoiceOver, NVDA). The audit checks the accessibility tree, not the speech.
- Firefox and Safari. The sweep and the keyboard ran on Chromium.
- The screens inside a VS Code panel. They get there in phase 4.
- Touch with a screen reader on a phone.
- Windows high contrast mode (forced colors).

## How to maintain

The sweep and the keyboard proofs are in `e2e/accessibility.spec.ts` and run with the rest of the end-to-end suite. A
new screen goes into that file, in both themes. A new acceptance goes into the file's list, with the exact rule and
element, never the whole rule, and with the reason on this page.
