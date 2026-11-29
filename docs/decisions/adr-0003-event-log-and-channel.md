# ADR-0003 — Event log as the source of the screen's state

- **Status:** accepted
- **Date:** 25/11/2026

## Context

The panel's state changes all the time and comes from several sides: sessions, subagents, task sources. The panel
opens and closes, and there can be several tabs. The screen cannot depend on having been open when something happened.

## Decision

Every fact becomes an event, written in order and never changed. The screens are projections of this log.

- The panel asks for the current snapshot over HTTP and then receives the new events over **WebSocket**, starting from
  the last one it saw.
- Commands go over **HTTP**.
- A session's full conversation is not copied. It is read from Claude Code's own storage, through the SDK's API. The
  log keeps what belongs to the panel: state, tree, pending items, audit and usage.

## Consequences

- Reloading, reconnecting and opening another tab always give the same screen.
- A recorded flow serves as a test, without spending tokens.
- The audit is already in the log.
- The log grows. It needs a retention period and compaction.
- Reading the conversation through the SDK's API depends on it also returning the subagents' messages. This is checked in phase
  0. If it does not, the log starts keeping a compact copy.

## Rejected alternatives

- **State only in memory, pushed to the screen.** It loses everything on reload and has no audit.
- **Events over SSE.** Simpler, and it already brings resumption. But over HTTP/1.1 the browser limits connections to 6
  per domain. With one stream open per tab, six tabs would block the commands. The embedded terminal also already asks
  for WebSocket.
- **Database of mutable tables, without a log.** It solves the screen, but loses the history, the audit and the test by
  recorded flow.
