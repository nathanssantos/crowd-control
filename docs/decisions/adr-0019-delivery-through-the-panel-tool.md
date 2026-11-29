# ADR-0019 — The agent delivers through the panel's tool, and the delivery appears in the conversation

- **Status:** accepted
- **Does not apply in this repository since ADR-0029**
- **Date:** 25/11/2026

## Context

A request usually ends in something made for the person to open: a report, a spreadsheet, a page, a review. The
deliverables tab already showed this, but only for two cases the panel recognizes on its own: the page published by
the pages tool and the review opened through the command line. Nothing appeared in the middle of the conversation.

For a file there is no reliable signal. The agent writes dozens of files in a request, and almost all of them are code.
Guessing by file type errs in both directions: a `.md` can be project documentation or the requested report. Claude
Code also has no "deliver file" tool in the terminal.

## Decision

1. **The panel gives the agent a deliver tool.** It receives a title and a file path or an address. The agent calls it
   once per thing, when it is ready. It is the only tool the panel adds to Claude Code, and it does nothing beyond
   recording the delivery.
2. **The agent decides what is a deliverable,** because only it knows who the file was made for. The panel's
   instructions say when to deliver and what not to deliver: an edited code file is not a deliverable.
3. **What the panel already recognized stays automatic:** a published page and an opened review do not need the tool.
4. **Every delivery becomes a card in the conversation,** at the point where it happened, with the link. It also goes
   into the deliverables tab. A subagent's delivery appears in the session's conversation, outside its block.
5. **The same thing delivered again updates the entry.** A page published again at the same address, or the same file,
   does not become a second deliverable. The conversation shows the update.
6. **The tool checks before accepting.** A file that does not exist, a folder, or an address that is not `http` is
   refused, with the reason, for the agent to fix. A refused delivery does not appear.
7. **The panel serves the delivered file,** by the identifier of the call that delivered it. No path comes from the
   screen.

## How the file is served

- It only opens what an agent delivered. An identifier that does not belong to a delivery finds nothing.
- It requires the installation cookie, like the whole API.
- Pages and drawings the agent wrote (`.html`, `.svg`) open without being able to run scripts or talk to the panel. It
  is the defense against a page made by the agent commanding the service with the person's session.
- Text opens as text. Images, PDFs and videos open in the browser. The rest is downloaded, with the file's name.
- Nothing from the panel's data folder is served, nor from the user's key folders (`.ssh`, `.aws` and similar).

## Consequences

- The panel now has its own tool in the engine. It does not change what the agent can do: it does not read, does not
  write and does not leave the machine. The call does not ask for permission.
- A conversation started in the terminal does not have the tool. There, only what the panel recognizes on its own
  applies.
- An HTML report with a chart made by a script opens without the chart. The way to see it whole is to open the file
  through the system. A button for this is left for later.

## What was proven

| Point | Status |
|---|---|
| The agent delivers on its own a file made for the person, without the request telling it to | Proven with the real Claude Code on 25/11/2026 (`pnpm proof:engine deliver`): it wrote the report, delivered it and did not ask for permission |
| The panel serves the delivered file | Proven in the same round, and by the service's tests |
| The card in the conversation and the tab | Core tested. The screen has the end-to-end test `e2e/deliverables.spec.ts` |

## Rejected alternatives

- **Recognizing a file by type.** It errs in both directions and floods the conversation: a screen reviewer takes more
  than a hundred screenshots in a round.
- **Reading the links in the agent's final answer.** It is free text. Any link mentioned would become a deliverable.
- **Opening the file as `file://`.** The browser refuses it, from a panel page.
