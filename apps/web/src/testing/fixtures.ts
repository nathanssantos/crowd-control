import type { AssistantVoice, DomainEvent, EventEnvelope } from '@crowd-control/protocol';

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

export const VOICES: AssistantVoice[] = [
  {
    id: 'pm_alex',
    label: 'Alex',
    language: 'pt-BR',
    accent: 'Brazilian',
    gender: 'male',
    grade: null,
    installed: true,
    sizeBytes: 523425,
  },
  {
    id: 'bf_emma',
    label: 'Emma',
    language: 'en-GB',
    accent: 'British',
    gender: 'female',
    grade: 'B-',
    installed: false,
    sizeBytes: 523420,
  },
  {
    id: 'af_heart',
    label: 'Heart',
    language: 'en-US',
    accent: 'American',
    gender: 'female',
    grade: 'A',
    installed: true,
    sizeBytes: 523425,
  },
];
