import type { AttentionItem, DomainEvent, EventEnvelope } from '@crowd-control/protocol';

export const FIXTURE_TIME = '2026-11-25T12:00:00.000Z';

export function envelopes(events: DomainEvent[], firstId = 1): EventEnvelope[] {
  return events.map((event, index) => ({
    ...event,
    id: firstId + index,
    at: new Date(Date.parse(FIXTURE_TIME) + index * 1000).toISOString(),
    stream: 'test',
  }));
}

export const shopStarted: DomainEvent[] = [
  {
    type: 'project.registered',
    payload: {
      project: { id: 'p1', name: 'Shop', path: '/repos/shop', createdAt: FIXTURE_TIME },
    },
  },
  {
    type: 'session.started',
    payload: {
      sessionId: 's1',
      projectId: 'p1',
      title: 'Shop',
      main: true,
      startedAt: FIXTURE_TIME,
    },
  },
];

export function attentionItem(overrides: Partial<AttentionItem> = {}): AttentionItem {
  return {
    id: 'a1',
    kind: 'permission',
    sessionId: 's1',
    projectId: 'p1',
    toolName: 'Bash',
    toolUseId: 't1',
    agentId: null,
    asker: { agentId: null, name: null, agentType: null, model: null, effort: null },
    title: 'Leave draft',
    description: '',
    input: { command: 'gh pr ready 12' },
    questions: [],
    canRemember: true,
    startsOnDecline: false,
    createdAt: FIXTURE_TIME,
    ...overrides,
  };
}
