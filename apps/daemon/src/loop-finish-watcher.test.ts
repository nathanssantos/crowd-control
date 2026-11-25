import type { DomainEvent, FinishedLoop, LoopLedger, LoopSummary } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { createLoopFinishWatcher, type RecordedFinish } from './loop-finish-watcher.ts';
import type { LoopReader } from './loops.ts';

const NOW = new Date('2026-11-25T12:00:00.000Z');
const A_MINUTE_AGO = '2026-11-25T11:59:00Z';
const YESTERDAY = '2026-11-24T12:00:00Z';
const PROJECT = { id: 'p1', path: '/repos/shop' };

function summary(scope: string, status: string, parts: Partial<LoopSummary> = {}): LoopSummary {
  return {
    scope,
    title: `Loop ${scope}`,
    status,
    mode: 'balanced',
    lastTick: A_MINUTE_AGO,
    reportUrl: null,
    updatedAt: A_MINUTE_AGO,
    counts: { done: 3, open: 0, inProgress: 0, blocked: 0, dropped: 1 },
    ...parts,
  };
}

function bench(first: LoopSummary[]) {
  let current = first;
  let fails = false;
  let ended = 'first-end';
  const records: { sessionId: string; loop: FinishedLoop }[] = [];
  const loops: LoopReader = {
    list: () =>
      fails
        ? Promise.reject(new Error('the bridge failed'))
        : Promise.resolve({ available: true, loops: current, unreadable: [] }),
    read: () =>
      Promise.resolve({ startedAt: '2026-11-20T10:00:00Z', endedAt: ended } as LoopLedger),
    markItem: () => Promise.reject(new Error('not used')),
    setStatus: () => Promise.reject(new Error('not used')),
  };
  const watcher = createLoopFinishWatcher({
    loops,
    now: () => NOW,
    projectOfSession: (sessionId) => (sessionId === 'unknown' ? null : PROJECT),
    recorded: (projectId, scope, endedAt): RecordedFinish | null => {
      const known = records.findLast(
        ({ loop }) =>
          loop.projectId === projectId && loop.scope === scope && loop.endedAt === endedAt,
      );
      return known ? { sessionId: known.sessionId, reportUrl: known.loop.reportUrl } : null;
    },
    record: (sessionId, loop) => records.push({ sessionId, loop }),
  });
  let id = 0;
  const see = (event: DomainEvent) => {
    id += 1;
    watcher.observe({ ...event, id, at: NOW.toISOString(), stream: 's' });
  };
  return {
    records,
    become(next: LoopSummary[]) {
      current = next;
    },
    endAgainAt(endedAt: string) {
      ended = endedAt;
    },
    breakTheBridge() {
      fails = true;
    },
    async touch(toolUseId: string, sessionId = 's1', input: Record<string, unknown> = TOUCH) {
      see({
        type: 'tool.started',
        payload: { sessionId, toolUseId, agentToolUseId: null, name: 'Bash', input },
      });
      see({
        type: 'tool.finished',
        payload: {
          sessionId,
          toolUseId,
          isError: false,
          output: '',
          truncated: false,
          structured: null,
        },
      });
      await watcher.settled();
    },
  };
}

const TOUCH = { command: 'python3 .claude/skills/workflow-loop/ledger.py epic-9 beat' };

describe('a loop that finishes while a session works on it', () => {
  it('is recorded on the session whose tool call closed it, with what the ledger says', async () => {
    const b = bench([summary('epic-9', 'DONE', { reportUrl: 'https://pages.test/report' })]);
    await b.touch('t1', 's1', { file_path: '/repos/shop/.claude/loops/epic-9.md' });
    expect(b.records).toEqual([
      {
        sessionId: 's1',
        loop: {
          projectId: 'p1',
          scope: 'epic-9',
          title: 'Loop epic-9',
          reportUrl: 'https://pages.test/report',
          counts: { done: 3, open: 0, inProgress: 0, blocked: 0, dropped: 1 },
          startedAt: '2026-11-20T10:00:00Z',
          endedAt: 'first-end',
        },
      },
    ]);
  });

  it('a loop that is still open is not announced', async () => {
    const b = bench([summary('epic-9', 'RUNNING'), summary('epic-8', 'PAUSED')]);
    await b.touch('t1');
    expect(b.records).toEqual([]);
  });

  it('a loop finished long ago is not announced when a session touches the ledgers', async () => {
    const b = bench([summary('old', 'DONE', { updatedAt: YESTERDAY })]);
    await b.touch('t1');
    expect(b.records).toEqual([]);
  });

  it('a tool call that does not touch the ledgers checks nothing', async () => {
    const b = bench([summary('epic-9', 'DONE')]);
    await b.touch('t1', 's1', { command: 'ls' });
    expect(b.records).toEqual([]);
  });

  it('is announced once: more ledger work after the end records nothing new', async () => {
    const b = bench([summary('epic-9', 'DONE', { reportUrl: 'https://pages.test/report' })]);
    await b.touch('t1');
    await b.touch('t2');
    await b.touch('t3', 's2');
    expect(b.records).toHaveLength(1);
  });

  it('the report published after the end goes to the session that finished the loop', async () => {
    const b = bench([summary('epic-9', 'DONE')]);
    await b.touch('t1');
    b.become([summary('epic-9', 'DONE', { reportUrl: 'https://pages.test/report' })]);
    await b.touch('t2', 's2');
    await b.touch('t3', 's2');
    expect(b.records.map(({ sessionId, loop }) => [sessionId, loop.reportUrl])).toEqual([
      ['s1', null],
      ['s1', 'https://pages.test/report'],
    ]);
  });

  it('a loop reopened and finished again is announced again', async () => {
    const b = bench([summary('epic-9', 'DONE')]);
    await b.touch('t1');
    b.become([summary('epic-9', 'RUNNING')]);
    await b.touch('t2');
    b.endAgainAt('second-end');
    b.become([summary('epic-9', 'DONE')]);
    await b.touch('t3');
    expect(b.records.map(({ loop }) => loop.endedAt)).toEqual(['first-end', 'second-end']);
  });

  it('a session of an unknown project, or a bridge that fails, records nothing and breaks nothing', async () => {
    const b = bench([summary('epic-9', 'DONE')]);
    await b.touch('t1', 'unknown');
    b.breakTheBridge();
    await expect(b.touch('t2')).resolves.toBeUndefined();
    expect(b.records).toEqual([]);
  });
});
