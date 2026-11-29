import type { DomainEvent, EventEnvelope } from '@crowd-control/protocol';

export const FIXTURE_TIME = '2026-11-25T12:00:00.000Z';

export function envelopes(stream: string, events: DomainEvent[]): EventEnvelope[] {
  return events.map((event, index) => ({
    ...event,
    id: index + 1,
    at: new Date(Date.parse(FIXTURE_TIME) + index * 1000).toISOString(),
    stream,
  }));
}
