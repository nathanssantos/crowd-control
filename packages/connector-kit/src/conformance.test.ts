import type { SourceItem } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { type ConformanceScenarios, checkConformance, CONFORMANCE_RULES } from './conformance.ts';
import type { Connector, ConnectorContext, SyncResult } from './contract.ts';
import { runSync, UNKNOWN_FORMAT } from './run.ts';

const MARKUP_TITLE = '<img src=x onerror="alert(1)"> Fix the <b>form</b>';
const NOW = '2026-11-25T12:00:00.000Z';
const now = () => new Date(NOW);
const at = (projectPath: string): ConnectorContext => ({ projectPath, now });

const scenarios: ConformanceScenarios = {
  healthy: at('healthy'),
  failing: at('failing'),
  partialFailure: { context: at('partial'), failingSource: 'cards' },
  markup: { context: at('markup'), itemId: 'cards:7', title: MARKUP_TITLE },
};

function item(source: string, id: string, title = `Item ${id}`): SourceItem {
  return {
    id: `${source}:${id}`,
    source,
    kind: 'task',
    reference: id,
    title,
    url: `https://source.test/${id}`,
    status: { raw: 'To do', category: 'todo' },
    parentId: null,
    updatedAt: null,
    due: null,
    boardKey: null,
  };
}

const OK = { state: 'ok' } as const;

function resultFor(projectPath: string): SyncResult {
  switch (projectPath) {
    case 'failing':
      throw new Error('HTTP 503');
    case 'partial':
      return {
        states: { cards: { state: 'error', message: 'HTTP 401' }, notes: OK },
        items: [item('notes', '1')],
        removedIds: [],
        nextCursor: 'c1',
        readAt: NOW,
      };
    case 'markup':
      return {
        states: { cards: OK, notes: OK },
        items: [item('cards', '7', MARKUP_TITLE)],
        removedIds: [],
        nextCursor: 'c1',
        readAt: NOW,
      };
    default:
      return {
        states: { cards: OK, notes: OK },
        items: [item('cards', '1'), item('notes', '2')],
        removedIds: [],
        nextCursor: 'c1',
        readAt: NOW,
      };
  }
}

function connector(overrides: Partial<Connector> = {}): Connector {
  return {
    manifest: {
      id: 'sample',
      name: 'Exemplo',
      sources: [
        { id: 'cards', name: 'Cards' },
        { id: 'notes', name: 'Notas' },
      ],
      capabilities: ['read'],
      pollIntervalSeconds: 90,
    },
    appliesTo: () => true,
    latest: (context) => resultFor(context.projectPath),
    sync: (context) => Promise.resolve(resultFor(context.projectPath)),
    ...overrides,
  };
}

function withHealthy(change: (result: SyncResult) => SyncResult): Partial<Connector> {
  const changed = (context: ConnectorContext) => {
    const result = resultFor(context.projectPath);
    return context.projectPath === 'healthy' ? change(result) : result;
  };
  return { latest: changed, sync: (context) => Promise.resolve(changed(context)) };
}

async function failedRules(candidate: Connector): Promise<string[]> {
  const report = await checkConformance(candidate, scenarios);
  return report.failed.map((failure) => failure.rule);
}

describe('connector conformance', () => {
  it('a connector that follows the contract passes every rule', async () => {
    const report = await checkConformance(connector(), scenarios);
    expect(report.failed).toEqual([]);
    expect(report.passed).toEqual([...CONFORMANCE_RULES]);
  });

  it('a poll shorter than a minute fails the manifest', async () => {
    const quick = connector();
    expect(
      await failedRules({ ...quick, manifest: { ...quick.manifest, pollIntervalSeconds: 10 } }),
    ).toEqual(['manifest_is_complete']);
  });

  it('a connector that cannot read fails the manifest', async () => {
    const blind = connector();
    expect(
      await failedRules({ ...blind, manifest: { ...blind.manifest, capabilities: [] } }),
    ).toEqual(['manifest_is_complete']);
  });

  it('a source with no state is caught', async () => {
    expect(
      await failedRules(connector(withHealthy((result) => ({ ...result, states: { cards: OK } })))),
    ).toContain('every_declared_source_has_a_state');
  });

  it('two items with one id are caught', async () => {
    expect(
      await failedRules(
        connector(
          withHealthy((result) => ({ ...result, items: [item('cards', '1'), item('cards', '1')] })),
        ),
      ),
    ).toEqual(['ids_are_unique']);
  });

  it('an id that does not start with its source is caught', async () => {
    const stray = { ...item('cards', '1'), id: '1' };
    expect(
      await failedRules(connector(withHealthy((result) => ({ ...result, items: [stray] })))),
    ).toContain('ids_name_their_source');
  });

  it('ids that change between two reads of the same data are caught', async () => {
    let read = 0;
    const counting = connector({
      sync: (context) => {
        const result = resultFor(context.projectPath);
        if (context.projectPath !== 'healthy') return Promise.resolve(result);
        read += 1;
        return Promise.resolve({ ...result, items: [item('cards', `n${String(read)}`)] });
      },
    });
    expect(await failedRules(counting)).toContain('ids_are_stable');
  });

  it('an item without its link is caught', async () => {
    const bare = { ...item('cards', '1'), url: null };
    expect(
      await failedRules(connector(withHealthy((result) => ({ ...result, items: [bare] })))),
    ).toContain('status_and_link_are_kept');
  });

  it('a failure answered as an empty list is caught', async () => {
    const quiet = connector({
      sync: (context) =>
        Promise.resolve(
          context.projectPath === 'failing'
            ? {
                states: { cards: OK, notes: OK },
                items: [],
                removedIds: [],
                nextCursor: 'c1',
                readAt: NOW,
              }
            : resultFor(context.projectPath),
        ),
    });
    expect(await failedRules(quiet)).toEqual(['failure_is_a_state_not_an_empty_list']);
  });

  it('a failure in one source that takes the others down is caught', async () => {
    const spreading = connector({
      sync: (context) =>
        context.projectPath === 'partial'
          ? Promise.reject(new Error('HTTP 401'))
          : Promise.resolve(resultFor(context.projectPath)),
    });
    expect(await failedRules(spreading)).toEqual(['failure_stays_in_its_source']);
  });

  it('a title rewritten from its markup is caught', async () => {
    const stripping = connector({
      sync: (context) =>
        Promise.resolve(
          context.projectPath === 'markup'
            ? { ...resultFor('markup'), items: [item('cards', '7', 'Fix the form')] }
            : resultFor(context.projectPath),
        ),
    });
    expect(await failedRules(stripping)).toEqual(['text_stays_text']);
  });

  it('a read that cannot continue from its own cursor is caught', async () => {
    const forgetful = connector({
      sync: (context, cursor) =>
        cursor === null
          ? Promise.resolve(resultFor(context.projectPath))
          : Promise.reject(new Error('unknown cursor')),
    });
    expect(await failedRules(forgetful)).toEqual(['cursor_moves_on']);
  });

  it('a manifest that declares one source twice is caught', async () => {
    const twice = connector();
    const cards = { id: 'cards', name: 'Cards' };
    expect(
      await failedRules({ ...twice, manifest: { ...twice.manifest, sources: [cards, cards] } }),
    ).toContain('manifest_is_complete');
  });

  it('a healthy read that reports a source in error is caught', async () => {
    expect(
      await failedRules(
        connector(
          withHealthy((result) => ({
            ...result,
            states: { cards: OK, notes: { state: 'error', message: 'down' } },
          })),
        ),
      ),
    ).toContain('result_follows_the_contract');
  });

  it('a partial failure that hides the failing source is caught', async () => {
    const hiding = connector({
      sync: (context) =>
        Promise.resolve(
          context.projectPath === 'partial'
            ? { ...resultFor('partial'), states: { cards: OK, notes: OK } }
            : resultFor(context.projectPath),
        ),
    });
    expect(await failedRules(hiding)).toEqual(['failure_stays_in_its_source']);
  });

  it('a partial failure that drops the items of the sources that worked is caught', async () => {
    const dropping = connector({
      sync: (context) =>
        Promise.resolve(
          context.projectPath === 'partial'
            ? { ...resultFor('partial'), items: [] }
            : resultFor(context.projectPath),
        ),
    });
    expect(await failedRules(dropping)).toEqual(['failure_stays_in_its_source']);
  });

  it('a markup item that disappears is caught', async () => {
    const losing = connector({
      sync: (context) =>
        Promise.resolve(
          context.projectPath === 'markup'
            ? { ...resultFor('markup'), items: [] }
            : resultFor(context.projectPath),
        ),
    });
    expect(await failedRules(losing)).toEqual(['text_stays_text']);
  });

  it('a connector that keeps nothing between reads is caught', async () => {
    expect(await failedRules(connector({ latest: () => null }))).toEqual([
      'latest_needs_no_source',
    ]);
  });
});

describe('running a sync', () => {
  it('a source that throws becomes an error of each of its sources, with the reason', async () => {
    const result = await runSync({ connector: connector(), context: at('failing'), cursor: 'c0' });
    expect(result).toEqual({
      states: {
        cards: { state: 'error', message: 'HTTP 503' },
        notes: { state: 'error', message: 'HTTP 503' },
      },
      items: [],
      removedIds: [],
      nextCursor: 'c0',
      readAt: NOW,
    });
  });

  it('an answer out of the contract becomes an error, never a list', async () => {
    const odd = connector({
      sync: () => Promise.resolve({ items: 'none' } as unknown as SyncResult),
    });
    const result = await runSync({ connector: odd, context: at('healthy'), cursor: null });
    expect(result.items).toEqual([]);
    expect(result.states.cards).toEqual({ state: 'error', message: UNKNOWN_FORMAT });
  });

  it('a throw that is not an Error still becomes an error state, with a generic reason', async () => {
    const odd = connector({
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- the case under test is a source that rejects with something that is not an Error
      sync: () => Promise.reject('text'),
    });
    const result = await runSync({ connector: odd, context: at('healthy'), cursor: null });
    expect(result.states.cards).toEqual({ state: 'error', message: 'unknown failure' });
    expect(result.nextCursor).toBe('none');
  });
});
