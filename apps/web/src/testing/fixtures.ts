import type { DomainEvent, EventEnvelope } from '@crowd-control/protocol';

export const FIXTURE_TIME = '2026-11-25T12:00:00.000Z';

export function envelopes(events: DomainEvent[], firstId = 1): EventEnvelope[] {
  return events.map((event, index) => ({
    ...event,
    id: firstId + index,
    at: new Date(Date.parse(FIXTURE_TIME) + index * 1000).toISOString(),
    stream: 'test',
  }));
}

export function projectRegistered(id: string, name: string): DomainEvent {
  return {
    type: 'project.registered',
    payload: {
      project: { id, name, path: `/repos/${name.toLowerCase()}`, createdAt: FIXTURE_TIME },
    },
  };
}

export const shopRegistered: DomainEvent[] = [projectRegistered('p1', 'Shop')];
