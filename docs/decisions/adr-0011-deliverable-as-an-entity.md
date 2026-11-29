# ADR-0011 — A deliverable is an entity, with a link everywhere it makes sense

- **Status:** accepted
- **Does not apply in this repository since ADR-0029**
- **Date:** 25/11/2026

## Context

Several skills end in something made for a person to open: the loop's delivery report, the open review, the survey
document, the release note, the meeting summary. Today its link appears once, in the middle of the terminal
conversation, and disappears with the scrolling.

## Decision

1. **A deliverable is a panel entity:** type, title, address (link or file), and the links to the project, the session,
   the flow step, the request and the work items.
2. **It is born in three ways,** the same as the flow: observed in the session (a published page, an opened review),
   declared by the skill in `flow.json` (`produces`), or read from the state the skill writes.
3. **It appears where the person would look for it:** in the flow step that produced it, on the card and in the work
   item's detail, in the request, in the session summary, on the loop screen and in a list of deliverables per project.
4. **The panel keeps the address, not the content.** The report stays where the skill published it.

## Consequences

- A loop's report is one click away from the task's card and the loop's graph.
- A new skill with a new deliverable does not change the screen: the type comes from the declaration, and the design
  is the same.
- A link can stop existing at the origin. The panel shows the deliverable as unavailable, without deleting the record.
- A deliverable that is a local project file opens in a preview inside the panel. An outside link opens outside.

## Rejected alternatives

- **Leaving the link only in the conversation.** That is today's problem.
- **Copying the content into the panel.** It creates a second version of the report, which ages.
- **Treating the deliverable as an attachment of the work item, at the source.** It would write to the board without
  the person asking. Whoever decides what goes onto the card at the source is still the skill.
