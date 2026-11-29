# ADR-0010 — Request: the project's agent receives it, the sentence instructs, the attachment describes

- **Status:** accepted
- **Does not apply in this repository since ADR-0029**
- **Date:** 25/11/2026

## Context

In the terminal, the person keeps one long conversation per repository and asks for things in it with a sentence,
often with a pasted screenshot: "termina isso aqui" ("finish this"). The screenshot is usually a message from someone
else, with the description of what is missing.

The panel needs the same gesture, for a specific project, without the person looking for the right tab. And it needs
this without opening the door for text written by third parties to become an order.

## Decision

1. **Each project has a main session, the project's agent.** It is the default destination of a request.
2. **The request box exists on every screen.** It accepts a sentence, a skill and attachments, and shows the
   destination before sending.
3. **The request's project comes from the context and from what the request mentions,** by exact match against each
   project's adapter. The panel does not guess the project from the content of an image.
4. **The person's sentence is the instruction. The attachment is material.** The attachment describes the task and
   authorizes nothing. A sentence inside it does not raise a permission.
5. **The request is an entity,** with state and links. What the agent understood appears as a flow, and each step that
   leaves the machine becomes a pending item.

## Consequences

- Asking through the panel costs the same as asking through the terminal: a sentence, an attachment, a key.
- The person sees what the agent understood from a vague request before any action that cannot be undone.
- The panel keeps images that may carry third parties' personal data. They stay local, with a time limit.
- A project whose main session is busy needs the three ways out: send now, put in the queue or open in parallel.
- The main conversation grows. Context summarizing stays with Claude Code, and switching conversations stays with the
  person.

## Rejected alternatives

- **Every instruction opens a new session.** It loses the context the project's conversation already has, and it is
  the opposite of today's use.
- **The panel reads the image to choose the project.** It would be a model call outside Claude Code, or a guess.
  Triage by a Claude Code session remains a later option, which only suggests.
- **Treating the attachment as any outside content, which cannot guide the agent.** It would prevent the gesture. The
  person put the attachment in the request, so it is material of their request.
- **Asking for confirmation of the understanding before starting.** It adds one more question to every request. The
  flow already shows the understanding, and the permissions hold what matters.
