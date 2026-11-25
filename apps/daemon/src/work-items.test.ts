import type { Deliverable } from '@crowd-control/core';
import type {
  CardMoved,
  CardReading,
  MoveCheck,
  MoveOutcome,
  WorkSnapshot,
} from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { NotFound } from './session-manager.ts';
import { createWorkItems, type SessionDeliverables } from './work-items.ts';

const NOW = '2026-11-25T13:00:00.000Z';
const NO_CARD: CardReading = { card: null, problem: 'HTTP 503', deliveries: [], hoursCard: null };

function collected(): WorkSnapshot {
  const item = (key: string, status: string, parentKey: string | null) => ({
    key,
    title: `Title of ${key}`,
    status,
    url: `https://example.test/t/${key}`,
    parentKey,
    hasDescription: true,
    updatedOn: null,
    queue: 'todo' as const,
    pendingSubtasks: 0,
  });
  const review = (number: number, cardKeys?: string[]) => ({
    repository: 'shop',
    number,
    title: `review ${String(number)}`,
    branch: null,
    url: null,
    draft: null,
    pipeline: null,
    role: 'mine' as const,
    ...(cardKeys ? { cardKeys } : {}),
  });
  return {
    collectedAt: '2026-11-25T12:00:00.000Z',
    board: { name: null, columns: ['todo', 'doing'] },
    items: [
      item('SHOP-1', 'doing', null),
      item('SHOP-3', 'todo', 'SHOP-1'),
      item('SHOP-4', 'todo', 'SHOP-3'),
    ],
    reviews: [review(12, ['SHOP-3']), review(8, ['SHOP-30']), review(5)],
    sources: { tasks: { state: 'ok' }, code: { state: 'ok' } },
  };
}

const PAGE: Deliverable = {
  id: 'd1',
  kind: 'page',
  title: 'Report',
  url: 'https://example.test/report',
  path: null,
  note: '',
  toolUseId: 't1',
  byMainAgent: true,
  at: '2026-11-25T11:00:00.000Z',
  updatedAt: '2026-11-25T11:30:00.000Z',
};

interface BenchOptions {
  reading?: CardReading;
  outcome?: MoveOutcome;
  check?: MoveCheck;
  snapshot?: WorkSnapshot | null;
}

function bench({ reading = NO_CARD, outcome, check, snapshot = collected() }: BenchOptions = {}) {
  const recorded: CardMoved[] = [];
  const statuses: [string, string][] = [];
  const asked: string[][] = [];
  const items = createWorkItems({
    board: {
      read: () => Promise.resolve(reading),
      checkMove: () =>
        check ? Promise.resolve(check) : Promise.reject(new Error('no check was expected')),
      move: () =>
        outcome ? Promise.resolve(outcome) : Promise.reject(new Error('no move was expected')),
    },
    work: {
      latest: () => ({ available: true, snapshot }),
      cardIsNow: (_path, key, status) => statuses.push([key, status]),
    },
    manager: {
      snapshot: () => ({
        requests: {
          r1: {
            id: 'r1',
            projectId: 'p1',
            sessionId: 's1',
            text: 'implement SHOP-3',
            attachments: [],
            createdAt: NOW,
            state: 'done',
          },
          r2: {
            id: 'r2',
            projectId: 'p1',
            sessionId: 's2',
            text: 'implement SHOP-30',
            attachments: [],
            createdAt: NOW,
            state: 'done',
          },
        },
      }),
      projectPath: () => '/shop',
      deliverablesOf: (sessionIds): SessionDeliverables[] => {
        asked.push(sessionIds);
        return sessionIds.map((sessionId) => ({ sessionId, deliverables: [PAGE] }));
      },
      recordCardMoved: (moved) => recorded.push(moved),
    },
    now: () => new Date(NOW),
  });
  return { items, recorded, statuses, asked };
}

describe('the detail of a card', () => {
  it('what the board said, completed by the last collection', async () => {
    const { items } = bench({
      reading: {
        card: {
          key: 'SHOP-3',
          title: 'Fresh title',
          status: 'doing',
          url: null,
          owner: 'someone',
          type: 'Story',
          description: 'Words',
          parent: { key: 'SHOP-1', title: null, status: null, url: null },
          children: [],
        },
        problem: null,
        deliveries: [],
        hoursCard: 'SHOP-3',
      },
    });
    const detail = await items.detail('p1', 'SHOP-3');
    expect(detail).toMatchObject({ fromTheBoard: true, readAt: NOW, problem: null });
    expect(detail.card).toEqual({
      key: 'SHOP-3',
      title: 'Fresh title',
      status: 'doing',
      url: 'https://example.test/t/SHOP-3',
      owner: 'someone',
      type: 'Story',
      description: 'Words',
      parent: {
        key: 'SHOP-1',
        title: 'Title of SHOP-1',
        status: 'doing',
        url: 'https://example.test/t/SHOP-1',
      },
      children: [
        {
          key: 'SHOP-4',
          title: 'Title of SHOP-4',
          status: 'todo',
          url: 'https://example.test/t/SHOP-4',
        },
      ],
    });
  });

  it('a board out of reach shows the last collection, dated by it, with the reason', async () => {
    const { items } = bench();
    expect(await items.detail('p1', 'SHOP-3')).toMatchObject({
      fromTheBoard: false,
      readAt: '2026-11-25T12:00:00.000Z',
      problem: 'HTTP 503',
      card: { key: 'SHOP-3', title: 'Title of SHOP-3', description: null },
    });
  });

  it('a card nobody knows is not found, with the reason', async () => {
    await expect(bench().items.detail('p1', 'SHOP-99')).rejects.toBeInstanceOf(NotFound);
    await expect(bench({ snapshot: null }).items.detail('p1', 'SHOP-3')).rejects.toThrow(
      'HTTP 503',
    );
  });

  it('its reviews are the ones that deliver it, or that the registry ties to it', async () => {
    const registered = {
      review: '5',
      stage: null,
      branch: null,
      hoursCard: null,
      hours: [],
    };
    const { items } = bench({ reading: { ...NO_CARD, deliveries: [registered] } });
    const { reviews } = await items.detail('p1', 'SHOP-3');
    expect(reviews.map((review) => review.number)).toEqual([12, 5]);
  });

  it('its deliverables are the ones of the sessions whose requests cite it, and no other', async () => {
    const { items, asked } = bench();
    const { deliverables } = await items.detail('p1', 'SHOP-3');
    expect(asked).toEqual([['s1']]);
    expect(deliverables).toEqual([
      {
        sessionId: 's1',
        id: 'd1',
        kind: 'page',
        title: 'Report',
        url: 'https://example.test/report',
        path: null,
        note: '',
        at: '2026-11-25T11:30:00.000Z',
      },
    ]);
  });
});

describe('moving a card from the panel', () => {
  const move = { from: 'todo', to: 'doing' };

  it('keeps the real status and records the move', async () => {
    const { items, statuses, recorded } = bench({
      outcome: { state: 'moved', status: 'doing', steps: [] },
    });
    await items.move('p1', 'SHOP-3', move);
    expect(statuses).toEqual([['SHOP-3', 'doing']]);
    expect(recorded).toEqual([
      {
        projectId: 'p1',
        key: 'SHOP-3',
        title: 'Title of SHOP-3',
        from: 'todo',
        to: 'doing',
        status: 'doing',
        reached: true,
      },
    ]);
  });

  it('a move that stopped half way is recorded as not reached', async () => {
    const { items, recorded } = bench({
      outcome: { state: 'stopped', status: 'half', steps: ['a'], reason: null, needsFields: [] },
    });
    await items.move('p1', 'SHOP-3', move);
    expect(recorded).toMatchObject([{ status: 'half', reached: false }]);
  });

  it('a check that finds the card elsewhere keeps the status it read, and records no move', async () => {
    const { items, statuses, recorded } = bench({
      check: {
        state: 'refused',
        code: 'moved_meanwhile',
        status: 'elsewhere',
        reason: null,
        needsFields: [],
      },
    });
    expect(await items.checkMove('p1', 'SHOP-3', move)).toMatchObject({ code: 'moved_meanwhile' });
    expect(statuses).toEqual([['SHOP-3', 'elsewhere']]);
    expect(recorded).toEqual([]);
  });

  it('a refused move changes nothing on the board, so nothing is recorded, but a status read is kept', async () => {
    const { items, statuses, recorded } = bench({
      outcome: {
        state: 'refused',
        code: 'moved_meanwhile',
        status: 'elsewhere',
        reason: null,
        needsFields: [],
      },
    });
    await items.move('p1', 'SHOP-3', move);
    expect(recorded).toEqual([]);
    expect(statuses).toEqual([['SHOP-3', 'elsewhere']]);
  });
});
