import type { EventEnvelope, TerminalOpening } from '@crowd-control/protocol';

export function terminalOpeningsIn(events: EventEnvelope[]): TerminalOpening[] {
  const openings = new Map<string, TerminalOpening>();
  for (const event of events) {
    if (event.type === 'terminal.opened') {
      openings.set(event.payload.terminalId, {
        ...event.payload,
        openedAt: event.at,
        end: null,
        exitCode: null,
        endedAt: null,
      });
    }
    if (event.type === 'terminal.closed') {
      const opening = openings.get(event.payload.terminalId);
      if (!opening) continue;
      const { end, exitCode } = event.payload;
      openings.set(opening.terminalId, { ...opening, end, exitCode, endedAt: event.at });
    }
  }
  return [...openings.values()].reverse();
}
