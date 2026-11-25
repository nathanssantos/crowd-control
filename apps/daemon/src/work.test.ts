import { cpSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import type { RunPython } from './skill-files.ts';
import { createWorkReader, WorkCollectionFailed, type WorkReaderOptions } from './work.ts';

const FIXTURE_QUEUE_SKILL = fileURLToPath(new URL('../fixtures/queue', import.meta.url));
const COLLECTED_AT = '2026-11-25T12:00:00.000Z';

function workspace(adapter = true): { project: string; options: WorkReaderOptions } {
  const root = mkdtempSync(join(tmpdir(), 'crowd-control-work-'));
  const project = join(root, 'project');
  mkdirSync(join(project, '.claude', 'skills'), { recursive: true });
  cpSync(FIXTURE_QUEUE_SKILL, join(project, '.claude', 'skills', 'queue'), { recursive: true });
  if (adapter) writeFileSync(join(project, '.claude', 'projeto.json'), '{}');
  return {
    project,
    options: {
      python: 'python3',
      personalSkillsDirectory: join(root, 'no-personal-skills'),
      snapshotsDirectory: join(root, 'saved-work'),
      now: () => new Date(COLLECTED_AT),
    },
  };
}

describe('the work of a project, read through its queue skill', () => {
  it('a project without the team adapter has no work to collect', async () => {
    const { project, options } = workspace(false);
    const reader = createWorkReader(options);
    expect(reader.latest(project)).toEqual({ available: false, snapshot: null });
    expect(await reader.refresh(project)).toEqual({ available: false, snapshot: null });
  });

  it('before the first collection there is nothing to show yet', () => {
    const { project, options } = workspace();
    expect(createWorkReader(options).latest(project)).toEqual({ available: true, snapshot: null });
  });

  it('a collection brings the cards once each, the board columns and the open reviews', async () => {
    const { project, options } = workspace();
    const reader = createWorkReader(options);
    const { snapshot } = await reader.refresh(project);
    expect(snapshot).toEqual({
      collectedAt: COLLECTED_AT,
      board: {
        name: 'Shop board',
        columns: ['backlog', 'ready to start', 'development', 'review', 'done'],
      },
      items: [
        {
          key: 'SHOP-3',
          title: 'Supplier screen',
          status: 'ready to start',
          url: 'https://example.test/t/SHOP-3',
          parentKey: 'SHOP-1',
          hasDescription: true,
          updatedOn: '2026-11-20',
          queue: 'todo',
          pendingSubtasks: 0,
        },
        {
          key: 'SHOP-2',
          title: 'Supplier API',
          status: 'development',
          url: 'https://example.test/t/SHOP-2',
          parentKey: 'SHOP-1',
          hasDescription: false,
          updatedOn: '2026-11-21',
          queue: 'in_flight',
          pendingSubtasks: 1,
        },
      ],
      reviews: [
        {
          repository: 'shop',
          number: 12,
          title: 'feat: supplier form',
          branch: 'feat/supplier-form',
          url: 'https://example.test/shop/pull/12',
          draft: true,
          pipeline: 'success',
          role: 'mine',
          cardKeys: ['SHOP-3'],
        },
        {
          repository: 'shop',
          number: 9,
          title: 'fix: tax rounding',
          branch: 'fix/tax-rounding',
          url: 'https://example.test/shop/pull/9',
          draft: null,
          pipeline: null,
          role: 'reviewer',
        },
      ],
      sources: { tasks: { state: 'ok' }, code: { state: 'ok' } },
      pendings: [
        {
          id: 'code:open_threads:shop:12',
          source: 'code',
          kind: 'open_threads',
          reference: '#12',
          title: 'feat: supplier form',
          url: 'https://example.test/shop/pull/12',
          count: 2,
          detail: null,
        },
        {
          id: 'code:review_requested:shop:9',
          source: 'code',
          kind: 'review_requested',
          reference: '#9',
          title: 'fix: tax rounding',
          url: 'https://example.test/shop/pull/9',
          count: null,
          detail: null,
        },
        {
          id: 'tasks:card_rejected:SHOP-5',
          source: 'tasks',
          kind: 'card_rejected',
          reference: 'SHOP-5',
          title: 'Tax field',
          url: 'https://example.test/t/SHOP-5',
          count: null,
          detail: null,
        },
        {
          id: 'tasks:card_to_move:SHOP-2',
          source: 'tasks',
          kind: 'card_to_move',
          reference: 'SHOP-2',
          title: 'Supplier API',
          url: null,
          count: null,
          detail: 'its review is open',
        },
      ],
    });
    expect(reader.latest(project).snapshot).toEqual(snapshot);
  });

  it('a source that failed is reported as failed, and the other one still arrives', async () => {
    const { project, options } = workspace();
    writeFileSync(join(project, '.claude', 'collect-fails'), '');
    const { snapshot } = await createWorkReader(options).refresh(project);
    expect(snapshot?.sources).toEqual({
      tasks: { state: 'ok' },
      code: { state: 'error', message: 'HTTP 401 — Unauthorized' },
    });
    expect(snapshot?.items).toHaveLength(2);
    expect(snapshot?.reviews).toEqual([]);
  });

  it('an answer that is not the expected one fails the collection and keeps the last good one', async () => {
    const { project, options } = workspace();
    const reader = createWorkReader(options);
    const first = await reader.refresh(project);
    writeFileSync(join(project, '.claude', 'collect-broken'), '');
    await expect(reader.refresh(project)).rejects.toBeInstanceOf(WorkCollectionFailed);
    expect(reader.latest(project)).toEqual(first);
  });

  it('the last collection survives a restart of the service', async () => {
    const { project, options } = workspace();
    const { snapshot } = await createWorkReader(options).refresh(project);
    expect(createWorkReader(options).latest(project)).toEqual({ available: true, snapshot });
  });

  it('a saved collection that can no longer be read counts as none', async () => {
    const { project, options } = workspace();
    await createWorkReader(options).refresh(project);
    for (const name of readdirSync(options.snapshotsDirectory)) {
      writeFileSync(join(options.snapshotsDirectory, name), '{"collectedAt":1}');
    }
    expect(createWorkReader(options).latest(project)).toEqual({ available: true, snapshot: null });
  });

  it('two refreshes asked together run one collection', async () => {
    const { project, options } = workspace();
    const run = vi.fn<RunPython>(() => Promise.resolve('{}'));
    const reader = createWorkReader({ ...options, run });
    const [first, second] = await Promise.all([reader.refresh(project), reader.refresh(project)]);
    expect(run).toHaveBeenCalledTimes(1);
    expect(first).toBe(second);
    await reader.refresh(project);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('a source the project did not configure is not an error', async () => {
    const { project, options } = workspace();
    const run: RunPython = () =>
      Promise.resolve(JSON.stringify({ tasks: { not_configured: true }, code: { shop: 'odd' } }));
    const { snapshot } = await createWorkReader({ ...options, run }).refresh(project);
    expect(snapshot?.sources.tasks).toEqual({ state: 'not_configured' });
    expect(snapshot?.sources.code).toMatchObject({ state: 'error' });
  });
});

describe('the cards a review delivers', () => {
  async function cardKeysOf(review: Record<string, unknown>): Promise<string[] | undefined> {
    const { project, options } = workspace();
    const run: RunPython = () =>
      Promise.resolve(JSON.stringify({ code: { shop: { mine: [{ number: 7, ...review }] } } }));
    const { snapshot } = await createWorkReader({ ...options, run }).refresh(project);
    return snapshot?.reviews[0]?.cardKeys;
  }

  it('are the ones its title or branch name; a card it only cites counts when it names none', async () => {
    expect(await cardKeysOf({ delivery_tasks: ['A-1'], cited_tasks: ['A-1', 'A-2'] })).toEqual([
      'A-1',
    ]);
    expect(await cardKeysOf({ delivery_tasks: [], cited_tasks: ['A-2'] })).toEqual(['A-2']);
    expect(await cardKeysOf({})).toBeUndefined();
  });
});

describe('the status of a card after a move', () => {
  it('is the one read back, also after a restart, and other cards stay as they were', async () => {
    const { project, options } = workspace();
    const reader = createWorkReader(options);
    await reader.refresh(project);
    reader.cardIsNow(project, 'SHOP-3', 'development');
    const statuses = (snapshot: ReturnType<typeof reader.latest>['snapshot']) =>
      snapshot?.items.map((item) => [item.key, item.status]);
    expect(statuses(reader.latest(project).snapshot)).toEqual([
      ['SHOP-3', 'development'],
      ['SHOP-2', 'development'],
    ]);
    expect(statuses(createWorkReader(options).latest(project).snapshot)?.[0]).toEqual([
      'SHOP-3',
      'development',
    ]);
  });

  it('before any collection there is nothing to update', () => {
    const { project, options } = workspace();
    const reader = createWorkReader(options);
    reader.cardIsNow(project, 'SHOP-3', 'development');
    expect(reader.latest(project).snapshot).toBeNull();
  });
});

describe('what a review of mine asks from me', () => {
  function pendingKinds(review: Record<string, unknown>): Promise<string[]> {
    const { project, options } = workspace();
    const run: RunPython = () =>
      Promise.resolve(
        JSON.stringify({
          code: { shop: { mine: [{ number: 7, title: 'feat', ...review }] } },
          tasks: { not_configured: true },
        }),
      );
    return createWorkReader({ ...options, run })
      .refresh(project)
      .then(({ snapshot }) => (snapshot?.pendings ?? []).map((pending) => pending.kind));
  }

  it('a quiet open review asks nothing', async () => {
    expect(await pendingKinds({ pipeline: 'running', draft: true })).toEqual([]);
  });

  it('a failed pipeline, a conflict and requested changes each ask for me', async () => {
    expect(
      await pendingKinds({ pipeline: 'failed', conflicts: true, merge_state: 'requested_changes' }),
    ).toEqual(['changes_requested', 'pipeline_failed', 'conflicts']);
  });

  it('approved, green, out of draft and without conflict: it is ready to merge', async () => {
    const ready = { approved_by: ['someone'], pipeline: 'success', draft: false, conflicts: false };
    expect(await pendingKinds(ready)).toEqual(['ready_to_merge']);
    expect(await pendingKinds({ ...ready, draft: true })).toEqual([]);
    expect(await pendingKinds({ ...ready, pipeline: 'running' })).toEqual([]);
    expect(await pendingKinds({ ...ready, merge_state: 'requested_changes' })).toEqual([
      'changes_requested',
    ]);
  });
});
