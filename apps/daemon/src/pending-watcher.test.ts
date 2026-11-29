import { cpSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pending } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { createLoopReader, loopReaderOptions } from './loops.ts';
import { createPendingWatcher } from './pending-watcher.ts';
import { createTestBench } from './testing.ts';
import { createWorkReader } from './work.ts';

const FIXTURES = fileURLToPath(new URL('../fixtures', import.meta.url));
const NOW = '2026-11-25T12:00:00.000Z';
const MINUTE_MS = 1000 * 60; // 1 min
const DAY_MS = 1000 * 60 * 60 * 24; // 1 day

function setup(skills: string[] = ['queue', 'workflow-loop']) {
  const bench = createTestBench();
  const claude = join(bench.projectPath, '.claude');
  mkdirSync(join(claude, 'loops'), { recursive: true });
  for (const skill of skills) {
    cpSync(join(FIXTURES, skill), join(claude, 'skills', skill), { recursive: true });
  }
  writeFileSync(join(claude, 'projeto.json'), '{}');
  const manager = bench.newManager();
  const projectId = manager.registerProject(bench.projectPath, 'Shop').id;
  const clock = { now: Date.parse(NOW) };
  const options = {
    python: 'python3',
    personalSkillsDirectory: join(bench.projectPath, 'no-personal-skills'),
  };
  const watcher = createPendingWatcher({
    manager,
    work: createWorkReader({
      ...options,
      now: () => new Date(clock.now),
    }),
    loops: createLoopReader(loopReaderOptions(options)),
    now: () => new Date(clock.now),
  });
  const pauseLoop = (scope: string, ageMs = 0) => {
    const file = join(claude, 'loops', `${scope}.md`);
    cpSync(join(FIXTURES, 'loops', 'epic-9.md'), file);
    const touched = new Date(clock.now - ageMs);
    utimesSync(file, touched, touched);
    return file;
  };
  const finishLoop = (
    scope: string,
    { ageMs = 0, ended = '2026-11-25T11:55:00Z', report = true } = {},
  ) => {
    const file = join(claude, 'loops', `${scope}.md`);
    const text = readFileSync(join(FIXTURES, 'loops', 'to-finish.md'), 'utf8')
      .replaceAll('to-finish', scope)
      .replace('status:  RUNNING', 'status:  DONE')
      .replace('ended:   —', `ended:   ${ended}`);
    writeFileSync(file, report ? text : text.replace(/^report:.*\n/m, ''));
    const touched = new Date(clock.now - ageMs);
    utimesSync(file, touched, touched);
  };
  const pendings = (): Pending[] => manager.snapshot().pendings[projectId] ?? [];
  return { bench, claude, manager, projectId, clock, watcher, pauseLoop, finishLoop, pendings };
}

function kinds(pendings: Pending[]): string[] {
  return pendings.map((pending) => `${pending.kind}:${pending.reference}`);
}

describe('what the service finds waiting for the person, by itself', () => {
  it('a check of the sources brings the reviews and the cards that ask for the person', async () => {
    const { watcher, projectId, pendings } = setup();
    await watcher.check(projectId, { collect: true });
    expect(kinds(pendings())).toEqual([
      'open_threads:#12',
      'review_requested:#9',
      'card_rejected:SHOP-5',
      'card_to_move:SHOP-2',
    ]);
    expect(pendings().every((pending) => pending.projectId === projectId && !pending.stale)).toBe(
      true,
    );
  });

  it('a paused loop waits for the person, with its first open question', async () => {
    const { watcher, projectId, pendings, pauseLoop } = setup();
    pauseLoop('epic-9');
    await watcher.check(projectId, { collect: false });
    expect(pendings()).toMatchObject([
      {
        id: 'loops:loop_paused:epic-9',
        kind: 'loop_paused',
        title: 'Supplier form',
        detail: 'Which centre?',
        count: 1,
      },
    ]);
  });

  it('a loop that went back to running leaves the list', async () => {
    const { watcher, projectId, pendings, pauseLoop } = setup();
    const file = pauseLoop('epic-9');
    await watcher.check(projectId, { collect: false });
    writeFileSync(file, readFileSync(file, 'utf8').replace('status:  PAUSED', 'status:  RUNNING'));
    await watcher.check(projectId, { collect: false });
    expect(pendings()).toEqual([]);
  });

  it('a loop paused and untouched for more than two weeks is not brought up', async () => {
    const { watcher, projectId, pendings, pauseLoop } = setup();
    pauseLoop('old-loop', DAY_MS * 15);
    await watcher.check(projectId, { collect: false });
    expect(pendings()).toEqual([]);
  });

  it('a source out of reach keeps what was already on screen, marked as from the last reading', async () => {
    const { watcher, projectId, pendings, claude } = setup();
    await watcher.check(projectId, { collect: true });
    writeFileSync(join(claude, 'collect-fails'), '');
    await watcher.check(projectId, { collect: true });
    const fromCode = pendings().filter((pending) => pending.source === 'code');
    expect(kinds(fromCode)).toEqual([
      'open_threads:#12',
      'review_requested:#9',
      'source_failed:code',
    ]);
    expect(fromCode.map((pending) => pending.stale)).toEqual([true, true, false]);
    expect(fromCode.at(-1)?.title).toBe('HTTP 401 — Unauthorized');
    expect(
      pendings().filter((pending) => pending.source === 'tasks' && !pending.stale),
    ).toHaveLength(2);
  });

  it('a collection that breaks altogether keeps everything from the last reading and says so', async () => {
    const { watcher, projectId, pendings, claude } = setup();
    await watcher.check(projectId, { collect: true });
    writeFileSync(join(claude, 'collect-broken'), '');
    await watcher.check(projectId, { collect: true });
    expect(kinds(pendings().filter((pending) => pending.kind === 'source_failed'))).toEqual([
      'source_failed:code',
      'source_failed:tasks',
    ]);
    expect(pendings().filter((pending) => pending.stale)).toHaveLength(4);
  });

  it('a project without the skills has nothing to watch', async () => {
    const { watcher, projectId, pendings } = setup([]);
    await watcher.check(projectId, { collect: true });
    expect(pendings()).toEqual([]);
  });

  it('a check of a project the panel does not know finds nothing', async () => {
    const { watcher } = setup();
    expect(await watcher.check('nope', { collect: true })).toEqual([]);
  });
});

describe('a loop that finished', () => {
  it('waits for the person once it ends, with the link of its report, and is recorded for the project', async () => {
    const { watcher, projectId, pendings, finishLoop, manager } = setup();
    finishLoop('epic-7');
    await watcher.check(projectId, { collect: false });
    expect(pendings()).toEqual([
      {
        id: 'loops:loop_finished:epic-7',
        projectId,
        source: 'loops',
        kind: 'loop_finished',
        reference: 'epic-7',
        title: 'Loop about to finish',
        url: 'https://example.test/reports/epic-7',
        count: null,
        detail: null,
        stale: false,
      },
    ]);
    expect(manager.finishedLoop(projectId, 'epic-7')).toMatchObject({
      endedAt: '2026-11-25T11:55:00Z',
    });
  });

  it('rings once, and stays in the list while the loop stays done', async () => {
    const { watcher, projectId, pendings, finishLoop, bench, clock } = setup();
    finishLoop('epic-7');
    await watcher.check(projectId, { collect: false });
    clock.now += MINUTE_MS * 30;
    await watcher.check(projectId, { collect: false });
    expect(kinds(pendings())).toEqual(['loop_finished:epic-7']);
    expect(bench.alerts).toHaveLength(1);
    expect(bench.store.readAfter(0).filter((event) => event.type === 'loop.finished')).toHaveLength(
      1,
    );
  });

  it('a loop that finished long before the service looked is not announced', async () => {
    const { watcher, projectId, pendings, finishLoop } = setup();
    finishLoop('epic-7', { ageMs: MINUTE_MS * 11 });
    await watcher.check(projectId, { collect: false });
    expect(pendings()).toEqual([]);
  });

  it('the report published after the end reaches the same item, without ringing again', async () => {
    const { watcher, projectId, pendings, finishLoop, bench } = setup();
    finishLoop('epic-7', { report: false });
    await watcher.check(projectId, { collect: false });
    expect(pendings()[0]?.url).toBeNull();
    finishLoop('epic-7');
    await watcher.check(projectId, { collect: false });
    expect(pendings()[0]?.url).toBe('https://example.test/reports/epic-7');
    expect(bench.alerts).toHaveLength(1);
  });

  it('a loop reopened and finished again is recorded again', async () => {
    const { watcher, projectId, finishLoop, manager, clock } = setup();
    finishLoop('epic-7');
    await watcher.check(projectId, { collect: false });
    clock.now += MINUTE_MS * 60;
    finishLoop('epic-7', { ended: '2026-11-25T12:55:00Z' });
    await watcher.check(projectId, { collect: false });
    expect(manager.finishedLoop(projectId, 'epic-7')?.endedAt).toBe('2026-11-25T12:55:00Z');
  });

  it('a loop that left the list takes its item with it, and the record survives a restart', async () => {
    const { watcher, projectId, pendings, finishLoop, claude, bench } = setup();
    finishLoop('epic-7');
    await watcher.check(projectId, { collect: false });
    expect(bench.newManager().finishedLoop(projectId, 'epic-7')).not.toBeNull();
    rmSync(join(claude, 'loops', 'epic-7.md'));
    await watcher.check(projectId, { collect: false });
    expect(pendings()).toEqual([]);
  });
});

describe('when the service looks', () => {
  it('the first tick collects, and the next collection waits for the interval of the settings', async () => {
    const { watcher, manager, clock, claude, pendings } = setup();
    manager.updateSettings({ sourceWatchMinutes: 10 });
    await watcher.tick();
    expect(pendings()).toHaveLength(4);

    writeFileSync(join(claude, 'collect-fails'), '');
    clock.now += MINUTE_MS * 5;
    await watcher.tick();
    expect(pendings().some((pending) => pending.kind === 'source_failed')).toBe(false);

    clock.now += MINUTE_MS * 6;
    await watcher.tick();
    expect(pendings().some((pending) => pending.kind === 'source_failed')).toBe(true);
  });

  it('with the watch turned off the sources are not collected, but the loops are still read', async () => {
    const { watcher, manager, pendings, pauseLoop } = setup();
    manager.updateSettings({ sourceWatchMinutes: 0 });
    pauseLoop('epic-9');
    await watcher.tick();
    expect(kinds(pendings())).toEqual(['loop_paused:epic-9']);
  });

  it('with needs-you turned off the sources are not collected, and the paused loops still reach the assistant', async () => {
    const { watcher, manager, pendings, pauseLoop, claude } = setup();
    manager.updateSettings({ features: { needsYou: false } });
    writeFileSync(join(claude, 'collect-fails'), '');
    pauseLoop('epic-9');
    await watcher.tick();
    expect(kinds(pendings())).toEqual(['loop_paused:epic-9']);
  });

  it('two checks of the same project asked together run once', async () => {
    const { watcher, projectId } = setup();
    const [first, second] = await Promise.all([
      watcher.check(projectId, { collect: true }),
      watcher.check(projectId, { collect: true }),
    ]);
    expect(first).toBe(second);
  });
});

describe('telling the person about it', () => {
  it('a new pending item rings once, and the same list found again does not', async () => {
    const { watcher, projectId, bench } = setup();
    await watcher.check(projectId, { collect: true });
    expect(bench.alerts.map((alert) => alert.body)).toEqual([
      'Shop: há pendência nova nas suas revisões, cards ou loops.',
    ]);
    await watcher.check(projectId, { collect: true });
    expect(bench.alerts).toHaveLength(1);
  });

  it('with the alerts turned off nothing rings, and the list still fills', async () => {
    const { watcher, projectId, bench, manager, pendings } = setup();
    manager.updateSettings({ alertsEnabled: false });
    await watcher.check(projectId, { collect: true });
    expect(bench.alerts).toEqual([]);
    expect(pendings()).toHaveLength(4);
  });
});
