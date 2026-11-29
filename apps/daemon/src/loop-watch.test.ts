import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createLoopWatch,
  keepLoopsWatched,
  LOOP_CHANGE_SETTLE_MS,
  LOOP_FOLDERS_CHECK_MS,
  loopsFolderOf,
} from './loop-watch.ts';

function bench(folders: Set<string>) {
  const watched = new Map<string, (fileName: string | null) => void>();
  const closed: string[] = [];
  const scheduled: { delayMs: number; task: () => void; cancelled: boolean }[] = [];
  const changes: [string, string][] = [];
  let projects = [
    { id: 'p1', path: '/work/loja' },
    { id: 'p2', path: '/work/estoque' },
  ];
  const watch = createLoopWatch({
    projects: () => projects,
    onChange: (projectId, scope) => changes.push([projectId, scope]),
    exists: (folder) => folders.has(folder),
    watchFolder: (folder, onChange) => {
      watched.set(folder, onChange);
      return {
        close: () => {
          closed.push(folder);
          watched.delete(folder);
        },
      };
    },
    later: (delayMs, task) => {
      const entry = { delayMs, task, cancelled: false };
      scheduled.push(entry);
      return () => {
        entry.cancelled = true;
      };
    },
  });
  return {
    watch,
    watched,
    closed,
    changes,
    settle: () => {
      for (const entry of scheduled.splice(0)) if (!entry.cancelled) entry.task();
    },
    scheduled,
    setProjects: (next: typeof projects) => {
      projects = next;
    },
  };
}

const SHOP_LOOPS = loopsFolderOf('/work/loja');
const STOCK_LOOPS = loopsFolderOf('/work/estoque');

function keeper(run: ReturnType<typeof bench>) {
  const checks: { delayMs: number; task: () => void; stopped: boolean }[] = [];
  const listeners = new Set<() => void>();
  const stop = keepLoopsWatched(run.watch, {
    every: (delayMs, task) => {
      const entry = { delayMs, task, stopped: false };
      checks.push(entry);
      return () => {
        entry.stopped = true;
      };
    },
    projectsChanged: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  });
  return {
    stop,
    checks,
    tellProjectsChanged: () => {
      for (const listener of listeners) listener();
    },
    listeners,
  };
}

describe('the loop watch kept while a feature needs it', () => {
  it('watches the loop folders, checks them every minute and when projects change', () => {
    const folders = new Set([SHOP_LOOPS]);
    const run = bench(folders);
    const kept = keeper(run);
    expect([...run.watched.keys()]).toEqual([SHOP_LOOPS]);
    expect(kept.checks.map((check) => check.delayMs)).toEqual([LOOP_FOLDERS_CHECK_MS]);
    folders.add(STOCK_LOOPS);
    kept.tellProjectsChanged();
    expect([...run.watched.keys()]).toEqual([SHOP_LOOPS, STOCK_LOOPS]);
  });

  it('closes every folder watcher, the minute check and the project listener once stopped', () => {
    const run = bench(new Set([SHOP_LOOPS, STOCK_LOOPS]));
    const kept = keeper(run);
    kept.stop();
    expect(run.watched.size).toBe(0);
    expect(run.closed).toEqual([SHOP_LOOPS, STOCK_LOOPS]);
    expect(kept.checks.every((check) => check.stopped)).toBe(true);
    expect(kept.listeners.size).toBe(0);
  });

  it('watches nothing again when a late check arrives after it stopped', () => {
    const run = bench(new Set([SHOP_LOOPS]));
    const kept = keeper(run);
    kept.stop();
    kept.checks[0]?.task();
    expect(run.watched.size).toBe(0);
  });
});

describe('the watch over the loop ledgers', () => {
  it('watches the loops folder of each project that has one', () => {
    const run = bench(new Set([SHOP_LOOPS]));
    run.watch.sync();
    expect([...run.watched.keys()]).toEqual([SHOP_LOOPS]);
  });

  it('tells once per ledger after the writes settle, and ignores what is not a ledger', () => {
    const run = bench(new Set([SHOP_LOOPS]));
    run.watch.sync();
    const tell = run.watched.get(SHOP_LOOPS);
    tell?.('epic-9.md');
    tell?.('epic-9.md');
    tell?.('to-close.md');
    tell?.('epic-9.md.swp');
    tell?.(null);
    expect(run.scheduled.every((entry) => entry.delayMs === LOOP_CHANGE_SETTLE_MS)).toBe(true);
    run.settle();
    expect(run.changes).toEqual([
      ['p1', 'epic-9'],
      ['p1', 'to-close'],
    ]);
  });

  it('starts watching a folder that appears later, and stops for a project that left', () => {
    const folders = new Set<string>();
    const run = bench(folders);
    run.watch.sync();
    expect(run.watched.size).toBe(0);
    folders.add(SHOP_LOOPS);
    run.watch.sync();
    run.watch.sync();
    expect([...run.watched.keys()]).toEqual([SHOP_LOOPS]);
    run.setProjects([{ id: 'p1', path: '/work/loja-nova' }]);
    run.watch.sync();
    expect(run.closed).toEqual([SHOP_LOOPS]);
  });

  it('stopping closes every watch and drops what was settling', () => {
    const run = bench(new Set([SHOP_LOOPS]));
    run.watch.sync();
    run.watched.get(SHOP_LOOPS)?.('epic-9.md');
    run.watch.stop();
    run.settle();
    expect(run.closed).toEqual([SHOP_LOOPS]);
    expect(run.changes).toEqual([]);
  });

  it('sees a real ledger written on disk', async () => {
    const project = mkdtempSync(join(tmpdir(), 'crowd-control-loops-'));
    mkdirSync(loopsFolderOf(project), { recursive: true });
    const changes: string[] = [];
    const watch = createLoopWatch({
      projects: () => [{ id: 'p1', path: project }],
      onChange: (_projectId, scope) => changes.push(scope),
    });
    watch.sync();
    await expect
      .poll(
        () => {
          if (changes.length === 0) {
            writeFileSync(join(loopsFolderOf(project), 'epic-9.md'), 'status:  PAUSED\n');
          }
          return changes;
        },
        { interval: LOOP_CHANGE_SETTLE_MS * 2, timeout: 10_000 },
      )
      .toContain('epic-9');
    watch.stop();
  });
});
