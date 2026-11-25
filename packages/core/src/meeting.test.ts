import type { DomainEvent, EventEnvelope, Pending, Review } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { meetingSummaryOf } from './meeting.ts';
import { applyToWorkspace, emptyWorkspace, type WorkspaceState } from './workspace.ts';

const SINCE = '2026-11-24T00:00:00.000Z';
const UNTIL = '2026-11-25T12:00:00.000Z';
const YESTERDAY = '2026-11-24T15:00:00.000Z';
const LAST_WEEK = '2026-11-18T15:00:00.000Z';

function at(time: string, events: DomainEvent[], firstId = 1): EventEnvelope[] {
  return events.map((event, index) => ({ ...event, id: firstId + index, at: time, stream: 'any' }));
}

function pending(kind: Pending['kind'], reference: string, title: string): Pending {
  return {
    id: `${kind}:${reference}`,
    projectId: 'p1',
    source: kind === 'card_rejected' ? 'tasks' : 'code',
    kind,
    reference,
    title,
    url: null,
    count: null,
    detail: null,
    stale: false,
  };
}

const setup: DomainEvent[] = [
  {
    type: 'project.registered',
    payload: { project: { id: 'p1', name: 'Loja', path: '/p/loja', createdAt: LAST_WEEK } },
  },
  {
    type: 'session.started',
    payload: {
      sessionId: 's1',
      projectId: 'p1',
      title: 'Fornecedor',
      main: true,
      startedAt: LAST_WEEK,
    },
  },
  {
    type: 'session.started',
    payload: {
      sessionId: 's2',
      projectId: 'p1',
      title: 'Frete',
      main: false,
      startedAt: LAST_WEEK,
    },
  },
  {
    type: 'request.created',
    payload: {
      request: {
        id: 'r1',
        projectId: 'p1',
        sessionId: 's1',
        text: 'Termina a tela de fornecedor\ncom o print',
        attachments: [],
        createdAt: LAST_WEEK,
      },
    },
  },
  {
    type: 'pendings.changed',
    payload: {
      projectId: 'p1',
      pendings: [
        pending('review_requested', '#9', 'fix: arredondamento'),
        pending('pipeline_failed', '#12', 'feat: fornecedor'),
        pending('card_rejected', 'SHOP-5', 'Totais'),
      ],
    },
  },
  { type: 'session.state_changed', payload: { sessionId: 's1', state: 'working' } },
  { type: 'session.failed', payload: { sessionId: 's2', message: 'boom' } },
  { type: 'session.state_changed', payload: { sessionId: 's2', state: 'failed' } },
];

const workspace: WorkspaceState = at(LAST_WEEK, setup).reduce(applyToWorkspace, emptyWorkspace());

const review = (number: number, draft: boolean): Review => ({
  repository: 'shop',
  number,
  title: `Revisão ${String(number)}`,
  branch: null,
  url: null,
  draft,
  pipeline: null,
  role: 'mine',
});

describe('the summary for the meeting', () => {
  it('what moved since yesterday comes from the log, in order, and nothing older', () => {
    const summary = meetingSummaryOf({
      workspace,
      reviews: {},
      since: SINCE,
      until: UNTIL,
      events: [
        ...at(LAST_WEEK, [
          {
            type: 'board.card_moved',
            payload: {
              projectId: 'p1',
              key: 'SHOP-1',
              title: 'Velho',
              from: 'a',
              to: 'b',
              status: 'b',
              reached: true,
            },
          },
        ]),
        ...at(YESTERDAY, [
          { type: 'request.state_changed', payload: { requestId: 'r1', state: 'done' } },
          {
            type: 'board.card_moved',
            payload: {
              projectId: 'p1',
              key: 'SHOP-3',
              title: 'Fornecedor',
              from: 'ready to start',
              to: 'desenvolvimento',
              status: 'desenvolvimento',
              reached: true,
            },
          },
          {
            type: 'hours.logged',
            payload: {
              projectId: 'p1',
              cardKey: 'SHOP-3',
              hoursCard: 'SHOP-3',
              hours: 1.5,
              description: 'Tela',
              logged: true,
            },
          },
          {
            type: 'hours.logged',
            payload: {
              projectId: 'p1',
              cardKey: 'SHOP-3',
              hoursCard: 'SHOP-3',
              hours: 9,
              description: 'Não confirmado',
              logged: false,
            },
          },
        ]),
      ],
    });
    expect(summary.moved).toEqual([
      {
        kind: 'request_finished',
        at: YESTERDAY,
        projectId: 'p1',
        sessionId: 's1',
        title: 'Termina a tela de fornecedor',
      },
      {
        kind: 'card_moved',
        at: YESTERDAY,
        projectId: 'p1',
        reference: 'SHOP-3',
        title: 'Fornecedor',
        from: 'ready to start',
        to: 'desenvolvimento',
        reached: true,
      },
      { kind: 'hours_logged', at: YESTERDAY, projectId: 'p1', reference: 'SHOP-3', hours: 1.5 },
    ]);
  });

  it('what waits for you comes from the pendings, and an open review of yours waits for others', () => {
    const summary = meetingSummaryOf({
      workspace,
      reviews: { p1: [review(12, false), review(14, false), review(15, true)] },
      events: [],
      since: SINCE,
      until: UNTIL,
    });
    expect(summary.waiting.map((fact) => [fact.on, fact.kind, fact.reference])).toEqual([
      ['you', 'review_requested', '#9'],
      ['you', 'card_rejected', 'SHOP-5'],
      ['others', 'review_waiting', '#14'],
    ]);
  });

  it('a review with a failed pipeline waits for its author, not for others', () => {
    const summary = meetingSummaryOf({
      workspace,
      reviews: { p1: [review(12, false)] },
      events: [],
      since: SINCE,
      until: UNTIL,
    });
    expect(summary.waiting.some((fact) => fact.reference === '#12')).toBe(false);
  });

  it('a failed pipeline and a failed session are blockers, a working session is running', () => {
    const summary = meetingSummaryOf({
      workspace,
      reviews: {},
      events: [],
      since: SINCE,
      until: UNTIL,
    });
    expect(summary.blockers.map((fact) => [fact.kind, fact.reference])).toEqual([
      ['pipeline_failed', '#12'],
      ['session_failed', 'Frete'],
    ]);
    expect(summary.running).toEqual([{ projectId: 'p1', sessionId: 's1', title: 'Fornecedor' }]);
  });

  it('a pending the person dismissed does not come back in the summary', () => {
    const dismissed = applyToWorkspace(workspace, {
      id: 99,
      at: UNTIL,
      stream: 'workspace',
      type: 'waiting.dismissed',
      payload: {
        key: 'p1:review_requested:#9',
        signature: JSON.stringify(['review_requested', '#9', 'fix: arredondamento', null, null]),
      },
    });
    const summary = meetingSummaryOf({
      workspace: dismissed,
      reviews: {},
      events: [],
      since: SINCE,
      until: UNTIL,
    });
    expect(summary.waiting.map((fact) => fact.reference)).toEqual(['SHOP-5']);
  });
});
