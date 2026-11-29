# ADR-0007 — Claude authentication

- **Status:** proposed. The decision for the office is open
- **Date:** 25/11/2026

## Context

The panel starts Claude Code through the Agent SDK. The official sources, checked on 25/11/2026, say:

- Whoever builds a product on the SDK must use an API key. Third parties cannot offer claude.ai login in their
  products, nor route requests through plan credentials on behalf of users.
- This does not stop a person from using Claude Code, unmodified, with their own subscription.
- The separation of SDK usage, planned for June 2026, is paused. The SDK with plan login still draws on the
  subscription's limits. The Max, Ultra and Team plans include monthly API credits.

None of them addresses, in these words, an internal tool that each dev installs on their own machine.

## Decision

1. **The panel never handles a Claude credential.** It does not ask for login, does not keep a token and does not relay
   requests. The authentication is the one already configured on the machine. With more than one account, each one is
   a Claude Code configuration folder, and login is still done by the person, in the official flow (ADR-0018).
2. **For own use, plan login applies.** It is what the sources describe as working today.
3. **For the office, the choice stays open** until the phase 6 pilot: each dev's plan login, or an API key. It is
   decided with the rule checked again at that time and, when in doubt, with a written answer from Anthropic.
4. **For third parties, only an API key.**

## Consequences

- Switching from plan login to an API key does not change code. It changes the machine's configuration.
- The setup assistant shows the active authentication, so nobody uses one without knowing.
- With plan login, several agents in parallel use up the person's limit faster. The panel shows the limit warning.
- With an API key, the cost becomes per use, and the panel needs to show the spending per session and per project.

## What reopens this decision

- The separation of SDK usage coming back into effect.
- The panel starting to be distributed outside the office.
- The phase 6 pilot.
