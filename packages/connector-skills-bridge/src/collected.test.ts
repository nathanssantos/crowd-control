import { UNKNOWN_FORMAT } from '@crowd-control/connector-kit';
import { describe, expect, it } from 'vitest';
import { snapshotOfCollected } from './collected.ts';

const COLLECTED_AT = '2026-11-25T12:00:00.000Z';
const REPOSITORY = 'shop/web';

function review(overrides: Record<string, unknown> = {}) {
  return { number: 7, title: 'Totals', approved_by: [], open_threads: [], ...overrides };
}

function codeWith(mine: unknown[], reviewer: unknown[] = []) {
  return { [REPOSITORY]: { mine, marked_as_reviewer: reviewer } };
}

function kindsOf(raw: unknown): string[] {
  return (snapshotOfCollected(raw, COLLECTED_AT).pendings ?? []).map((pending) => pending.kind);
}

describe('collected snapshot: sources', () => {
  it('a missing source and one marked as not configured both read as not configured', () => {
    const snapshot = snapshotOfCollected({ code: { not_configured: true } }, COLLECTED_AT);
    expect(snapshot.sources).toEqual({
      tasks: { state: 'not_configured' },
      code: { state: 'not_configured' },
    });
    expect(snapshot).toMatchObject({ board: { name: null, columns: [] }, items: [], reviews: [] });
  });

  it('a source in a shape this version does not read is an error with the unknown format message', () => {
    const snapshot = snapshotOfCollected({ tasks: { todo: 'many' } }, COLLECTED_AT);
    expect(snapshot.sources.tasks).toEqual({ state: 'error', message: UNKNOWN_FORMAT });
  });

  it('the board keeps its name and the columns it really has', () => {
    const snapshot = snapshotOfCollected(
      { tasks: { list: 'Shop', board_coherence: { actual_board_columns: ['Todo', 'Done'] } } },
      COLLECTED_AT,
    );
    expect(snapshot.board).toEqual({ name: 'Shop', columns: ['Todo', 'Done'] });
  });
});

describe('collected snapshot: items', () => {
  it('a card listed in both queues appears once, in the todo queue, with the later details', () => {
    const snapshot = snapshotOfCollected(
      {
        tasks: {
          todo: [{ key: 'SHOP-1', title: 'Old' }],
          in_flight: [
            { key: 'SHOP-1', title: 'New', pending_subtasks: [{}, {}], has_description: true },
          ],
        },
      },
      COLLECTED_AT,
    );
    expect(snapshot.items).toEqual([
      {
        key: 'SHOP-1',
        title: 'New',
        status: '',
        url: null,
        parentKey: null,
        hasDescription: true,
        updatedOn: null,
        queue: 'todo',
        pendingSubtasks: 2,
      },
    ]);
  });
});

describe('collected snapshot: reviews', () => {
  it('the cards a review delivers win over the cards it only cites', () => {
    const snapshot = snapshotOfCollected(
      {
        code: codeWith([
          review({ number: 1, delivery_tasks: ['SHOP-1'], cited_tasks: ['SHOP-9'] }),
          review({ number: 2, delivery_tasks: [], cited_tasks: ['SHOP-9'] }),
          review({ number: 3 }),
        ]),
      },
      COLLECTED_AT,
    );
    expect(snapshot.reviews.map((each) => each.cardKeys)).toEqual([
      ['SHOP-1'],
      ['SHOP-9'],
      undefined,
    ]);
  });

  it('a review of mine raises one pending per problem, and the threads carry their count', () => {
    const snapshot = snapshotOfCollected(
      {
        code: codeWith([
          review({
            open_threads: [{}, {}, {}],
            merge_state: 'requested_changes',
            pipeline: 'failed',
            conflicts: true,
          }),
        ]),
      },
      COLLECTED_AT,
    );
    expect(
      (snapshot.pendings ?? []).map((pending) => [pending.id, pending.kind, pending.count]),
    ).toEqual([
      ['code:open_threads:shop/web:7', 'open_threads', 3],
      ['code:changes_requested:shop/web:7', 'changes_requested', null],
      ['code:pipeline_failed:shop/web:7', 'pipeline_failed', null],
      ['code:conflicts:shop/web:7', 'conflicts', null],
    ]);
  });

  it('a review is ready to merge only when approved, green, ready, without conflicts or changes asked', () => {
    const ready = review({ approved_by: ['lead'], pipeline: 'success', draft: false });
    expect(kindsOf({ code: codeWith([ready]) })).toEqual(['ready_to_merge']);
    expect(kindsOf({ code: codeWith([{ ...ready, draft: true }]) })).toEqual([]);
    expect(kindsOf({ code: codeWith([{ ...ready, approved_by: [] }]) })).toEqual([]);
    expect(kindsOf({ code: codeWith([{ ...ready, pipeline: 'running' }]) })).toEqual([]);
    expect(kindsOf({ code: codeWith([{ ...ready, conflicts: true }]) })).toEqual(['conflicts']);
    expect(kindsOf({ code: codeWith([{ ...ready, merge_state: 'requested_changes' }]) })).toEqual([
      'changes_requested',
    ]);
  });

  it('a review where I am the reviewer is a review request with its link', () => {
    const snapshot = snapshotOfCollected(
      { code: codeWith([], [review({ number: 9, url: 'https://code.test/9' })]) },
      COLLECTED_AT,
    );
    expect(snapshot.pendings).toEqual([
      {
        id: 'code:review_requested:shop/web:9',
        source: 'code',
        kind: 'review_requested',
        reference: '#9',
        title: 'Totals',
        url: 'https://code.test/9',
        count: null,
        detail: null,
      },
    ]);
  });
});

describe('collected snapshot: card pendings', () => {
  it('a rejected card and a card to move become pendings, the move with its reason', () => {
    const snapshot = snapshotOfCollected(
      {
        tasks: {
          rejected: [{ key: 'SHOP-2', title: 'Form', url: 'https://board.test/SHOP-2' }],
          cards_to_move: [
            { key: 'SHOP-3', title: 'Merged', why: 'merged into develop' },
            { key: 'SHOP-4' },
          ],
        },
      },
      COLLECTED_AT,
    );
    expect(snapshot.pendings).toEqual([
      {
        id: 'tasks:card_rejected:SHOP-2',
        source: 'tasks',
        kind: 'card_rejected',
        reference: 'SHOP-2',
        title: 'Form',
        url: 'https://board.test/SHOP-2',
        count: null,
        detail: null,
      },
      {
        id: 'tasks:card_to_move:SHOP-3',
        source: 'tasks',
        kind: 'card_to_move',
        reference: 'SHOP-3',
        title: 'Merged',
        url: null,
        count: null,
        detail: 'merged into develop',
      },
      {
        id: 'tasks:card_to_move:SHOP-4',
        source: 'tasks',
        kind: 'card_to_move',
        reference: 'SHOP-4',
        title: '',
        url: null,
        count: null,
        detail: null,
      },
    ]);
  });

  it('cards to move in a shape this version does not read are left out, not guessed', () => {
    expect(kindsOf({ tasks: { cards_to_move: { SHOP: 'move' } } })).toEqual([]);
  });
});
