# ADR-0012 — Guides: declared steps that lead the person through the interface itself

- **Status:** accepted
- **Does not apply in this repository since ADR-0029**
- **Date:** 25/11/2026

## Context

The panel is for people who use the terminal today and, later, for people who do not program. A screen with many areas
needs to teach itself: where to ask, where to answer, where to follow along. A separate help text does not solve it,
because the person has to go back to the screen and find the control.

## Decision

1. **A "?" button in the header** opens a menu with what the panel does. Each entry starts a guide.
2. **A guide leads through the real interface,** step by step, until the person triggers the function they chose. Each
   step points at a real control and darkens the rest.
3. **The step advances when the person does the thing.** The screen emits a signal on the real code path (the dialog
   opened, the attachment went in, the request was sent), and the guide listens. The guide never acts for the person
   nor sends anything on its own.
4. **A guide is data.** A guide is a list of steps declared in a file. A new guide does not ask for screen code.
5. **On the first run,** the "Primeiros passos" ("First steps") guide offers itself on its own, once.
6. **The guide engine is our own,** on top of the components of `packages/ui`. No tour library comes in.

## Consequences

- The help and the function are the same screen. Whoever finishes the guide has already done what they wanted.
- The guides break if a control disappears. The target of each step is a dedicated attribute on the element, and a
  test walks through the main guides.
- The engine is one more piece of code to maintain, a small one: a pure function of steps and a highlight component.
- The guides work in demo mode, which is where they are tested.

## Rejected alternatives

- **Ready-made tour library.** It brings its own stylesheet, outside the panel's tokens, and focus and screen reader
  control is left to it. Some of the best known have a license that does not fit.
- **Help page with text and images.** It ages with every screen change and leads nobody.
- **A tour that only shows balloons, with "next" on every step.** The person reaches the end without having done
  anything.
- **An assistant that performs the action for the person.** It hides the control they need to learn, and sending a
  request on their behalf is not a guide's role.
