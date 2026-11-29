import { checkConformance, type ConnectorContext } from '@crowd-control/connector-kit';
import type { WorkSnapshot } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { snapshotOfCollected } from './collected.ts';
import { createSkillsBridgeConnector, sourceItemsOf } from './connector.ts';

const COLLECTED_AT = '2026-11-25T12:00:00.000Z';
const MARKUP_TITLE = '<script>alert(1)</script> Supplier form';
const now = () => new Date(COLLECTED_AT);

const card = (key: string, title: string, status: string) => ({
  key,
  title,
  status,
  url: `https://board.test/${key}`,
  parent: null,
});

const healthyTasks = {
  list: 'Shop',
  todo: [card('SHOP-3', 'Supplier form', 'Ready to start')],
  in_flight: [{ ...card('SHOP-4', 'Totals', 'In progress'), parent: 'SHOP-1' }],
  rejected: [],
};

const healthyCode = {
  'shop/web': {
    mine: [
      {
        number: 42,
        title: 'Supplier form',
        url: 'https://code.test/42',
        draft: false,
        approved_by: [],
        open_threads: [],
      },
    ],
    marked_as_reviewer: [],
  },
};

const collectedBy: Record<string, unknown> = {
  healthy: { tasks: healthyTasks, code: healthyCode },
  partial: { tasks: { error: 'HTTP 401 — Unauthorized' }, code: healthyCode },
  markup: { tasks: { ...healthyTasks, todo: [card('SHOP-7', MARKUP_TITLE, 'Ready')] }, code: {} },
};

function bridge() {
  const saved = new Map<string, WorkSnapshot>();
  return createSkillsBridgeConnector({
    appliesTo: (projectPath) => projectPath !== 'elsewhere',
    latest: (projectPath) => saved.get(projectPath) ?? null,
    collect: (projectPath) => {
      if (projectPath === 'failing') {
        return Promise.reject(new Error('The queue skill did not answer as expected: exit 1'));
      }
      const snapshot = snapshotOfCollected(collectedBy[projectPath], COLLECTED_AT);
      saved.set(projectPath, snapshot);
      return Promise.resolve(snapshot);
    },
  });
}

const at = (projectPath: string): ConnectorContext => ({ projectPath, now });

describe('the skills bridge as a connector', () => {
  it('passes every rule of the connector kit', async () => {
    const report = await checkConformance(bridge(), {
      healthy: at('healthy'),
      failing: at('failing'),
      partialFailure: { context: at('partial'), failingSource: 'tasks' },
      markup: { context: at('markup'), itemId: 'tasks:SHOP-7', title: MARKUP_TITLE },
    });
    expect(report.failed).toEqual([]);
  });

  it('a card keeps its real column, its link and its parent', async () => {
    const result = await bridge().sync(at('healthy'), null);
    expect(result.items.find((item) => item.id === 'tasks:SHOP-4')).toEqual({
      id: 'tasks:SHOP-4',
      source: 'tasks',
      kind: 'task',
      reference: 'SHOP-4',
      title: 'Totals',
      url: 'https://board.test/SHOP-4',
      status: { raw: 'In progress', category: 'in_progress' },
      parentId: 'tasks:SHOP-1',
      updatedAt: null,
      due: null,
      boardKey: 'SHOP-4',
    });
  });

  it('an open review is an item in review, named by its number', async () => {
    const result = await bridge().sync(at('healthy'), null);
    expect(result.items.find((item) => item.kind === 'review')).toMatchObject({
      id: 'code:shop/web#42',
      reference: '#42',
      status: { raw: 'open', category: 'in_review' },
      boardKey: null,
    });
  });

  it('a draft review keeps the draft status', () => {
    const snapshot = snapshotOfCollected(
      {
        code: {
          'shop/web': {
            mine: [{ number: 43, title: 'Draft', draft: true }],
            marked_as_reviewer: [],
          },
        },
      },
      COLLECTED_AT,
    );
    expect(sourceItemsOf(snapshot)[0]?.status).toEqual({ raw: 'draft', category: 'in_review' });
  });

  it('a project never collected has no latest result', () => {
    expect(bridge().latest(at('healthy'))).toBeNull();
  });

  it('a card that left the collection is reported as removed', async () => {
    collectedBy.shrunk = { tasks: { ...healthyTasks, in_flight: [] }, code: healthyCode };
    const saved = snapshotOfCollected(collectedBy.healthy, COLLECTED_AT);
    const shrinking = createSkillsBridgeConnector({
      appliesTo: () => true,
      latest: () => saved,
      collect: () => Promise.resolve(snapshotOfCollected(collectedBy.shrunk, COLLECTED_AT)),
    });
    const result = await shrinking.sync(at('healthy'), null);
    expect(result.removedIds).toEqual(['tasks:SHOP-4']);
  });

  it('a project without the queue skill reports its sources as not configured', async () => {
    const connector = createSkillsBridgeConnector({
      appliesTo: () => false,
      latest: () => null,
      collect: () => Promise.resolve(null),
    });
    expect(connector.appliesTo(at('elsewhere'))).toBe(false);
    const result = await connector.sync(at('elsewhere'), null);
    expect(result.states).toEqual({
      tasks: { state: 'not_configured' },
      code: { state: 'not_configured' },
    });
  });

  it('every card and every review of a collection becomes one item', () => {
    const snapshot = snapshotOfCollected(collectedBy.healthy, COLLECTED_AT);
    expect(sourceItemsOf(snapshot).map((item) => item.id)).toEqual([
      'tasks:SHOP-3',
      'tasks:SHOP-4',
      'code:shop/web#42',
    ]);
  });
});
