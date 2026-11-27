import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { FinishedLoop, Pending, TerminalSession } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { NotFound, Refused } from './errors.ts';
import { createTestBench, type TestBench } from './testing.ts';

const SEEN_AT = '2026-11-25T12:00:00.000Z';

function oldRow(bench: TestBench, type: string, stream: string, payload: unknown): void {
  bench.database
    .prepare('INSERT INTO events (at, stream, type, payload) VALUES (?, ?, ?, ?)')
    .run(SEEN_AT, stream, type, JSON.stringify(payload));
}

function review(projectId: string, id = 'code:review_requested:shop:7'): Pending {
  return {
    id,
    projectId,
    source: 'code',
    kind: 'review_requested',
    reference: '#7',
    title: 'Add the discount',
    url: null,
    count: null,
    detail: null,
    stale: false,
  };
}

function terminal(projectId: string, waiting = false): TerminalSession {
  return {
    id: 't1',
    projectId,
    directory: '/repos/shop',
    title: null,
    state: waiting ? 'waiting' : 'working',
    waiting: waiting
      ? {
          kind: 'question',
          toolName: 'AskUserQuestion',
          text: 'Which?',
          options: [],
          since: SEEN_AT,
        }
      : null,
    agents: [],
    startedAt: SEEN_AT,
    lastActivityAt: SEEN_AT,
  };
}

function finished(projectId: string): FinishedLoop {
  return {
    projectId,
    scope: 'epic-9',
    title: 'epic-9 — Supplier form',
    reportUrl: null,
    counts: { done: 3, open: 0, inProgress: 0, blocked: 0, dropped: 0 },
    startedAt: null,
    endedAt: SEEN_AT,
  };
}

describe('a database written by the panel that drove sessions', () => {
  it('still opens: what only fed what left is skipped, what still has a reader is kept', () => {
    const bench = createTestBench();
    const projectPath = join(bench.projectPath, 'shop');
    mkdirSync(projectPath);
    oldRow(bench, 'project.registered', 'workspace', {
      project: { id: 'p1', name: 'Shop', path: projectPath, createdAt: SEEN_AT },
    });
    oldRow(bench, 'session.started', 'session:s1', {
      sessionId: 's1',
      projectId: 'p1',
      title: 'Shop',
      main: true,
      startedAt: SEEN_AT,
    });
    oldRow(bench, 'request.created', 'session:s1', { request: { id: 'r1' } });
    oldRow(bench, 'workspace.settings_changed', 'workspace', {
      settings: {
        defaultPermissionMode: 'auto',
        alertsEnabled: false,
        profiles: {},
        maxAgentsAtOnce: 3,
      },
    });
    oldRow(bench, 'loop.finished', 'session:s1', { sessionId: 's1', loop: finished('p1') });
    const manager = bench.newManager();
    const state = manager.snapshot();
    expect(Object.keys(state)).toEqual([
      'lastEventId',
      'settings',
      'projects',
      'accounts',
      'accountOrder',
      'pendings',
      'dismissed',
      'limits',
      'terminals',
    ]);
    expect(state.projects.p1?.path).toBe(projectPath);
    expect(state.settings).toEqual({ alertsEnabled: false });
    expect(state.lastEventId).toBe(5);
    expect(manager.finishedLoop('p1', 'epic-9')).toMatchObject({ endedAt: SEEN_AT });
  });
});

describe('the projects', () => {
  it('a folder is registered once, named after itself unless the person names it', () => {
    const bench = createTestBench();
    const manager = bench.newManager();
    const first = manager.registerProject(bench.projectPath, undefined);
    expect(manager.registerProject(bench.projectPath, 'Other')).toEqual(first);
    expect(first.name).toBe(bench.projectPath.split('/').at(-1));
    expect(manager.knownProjects()).toEqual([{ id: first.id, path: bench.projectPath }]);
  });

  it('a path that is not a folder is refused, and an unknown project is not found', () => {
    const bench = createTestBench();
    const manager = bench.newManager();
    expect(() => manager.registerProject(join(bench.projectPath, 'missing'), 'X')).toThrow(Refused);
    expect(() => manager.projectPath('nope')).toThrow(NotFound);
    expect(() => {
      manager.removeProject('nope');
    }).toThrow(NotFound);
  });

  it('removing a project forgets the loops it finished', () => {
    const bench = createTestBench();
    const manager = bench.newManager();
    const { id } = manager.registerProject(bench.projectPath, 'Shop');
    manager.recordLoopFinished(finished(id));
    manager.removeProject(id);
    expect(manager.finishedLoop(id, 'epic-9')).toBeNull();
    expect(bench.newManager().finishedLoop(id, 'epic-9')).toBeNull();
  });

  it('a loop of a project the service does not know is not recorded', () => {
    const bench = createTestBench();
    const manager = bench.newManager();
    manager.recordLoopFinished(finished('nope'));
    expect(bench.store.lastEventId()).toBe(0);
  });
});

describe('the settings', () => {
  it('change one field at a time and survive a restart of the service', () => {
    const bench = createTestBench();
    bench.newManager().updateSettings({ sourceWatchMinutes: 5 });
    const manager = bench.newManager();
    manager.updateSettings({ alertsEnabled: false });
    expect(bench.newManager().snapshot().settings).toEqual({
      alertsEnabled: false,
      sourceWatchMinutes: 5,
    });
  });

  it('the test alert rings even with nothing waiting', () => {
    const bench = createTestBench();
    bench.newManager().testAlert();
    expect(bench.alerts).toEqual([
      { title: 'Crowd Control', body: 'Crowd Control: este é um aviso de teste.' },
    ]);
  });
});

describe('what waits for the person', () => {
  it('the same list recorded again records nothing new', () => {
    const bench = createTestBench();
    const manager = bench.newManager();
    const { id } = manager.registerProject(bench.projectPath, 'Shop');
    manager.recordPendings(id, [review(id)]);
    const before = bench.store.lastEventId();
    manager.recordPendings(id, [review(id)]);
    expect(bench.store.lastEventId()).toBe(before);
  });

  it('marked as handled it leaves the list until restored; an unknown key is not found', () => {
    const bench = createTestBench();
    const manager = bench.newManager();
    const { id } = manager.registerProject(bench.projectPath, 'Shop');
    manager.recordPendings(id, [review(id)]);
    const key = `${id}:code:review_requested:shop:7`;
    manager.dismissWaiting(key);
    expect(manager.snapshot().dismissed).toHaveProperty([key]);
    manager.restoreWaiting(key);
    expect(manager.snapshot().dismissed).toEqual({});
    expect(() => {
      manager.dismissWaiting('p1:nothing');
    }).toThrow(NotFound);
    expect(() => {
      manager.restoreWaiting(key);
    }).toThrow(NotFound);
  });
});

describe('the sessions of the terminal', () => {
  it('are recorded, forgotten, and call the person by the name of the project', () => {
    const bench = createTestBench();
    const manager = bench.newManager();
    const { id } = manager.registerProject(bench.projectPath, 'Shop');
    manager.recordTerminal(terminal(id, true));
    expect(manager.snapshot().terminals.t1?.state).toBe('waiting');
    manager.callForTerminal(id);
    expect(bench.alerts.map((alert) => alert.body)).toEqual([
      'Shop: uma sessão do terminal espera você.',
    ]);
    manager.forgetTerminal('t1');
    expect(manager.snapshot().terminals).toEqual({});
  });

  it('with the alerts turned off nobody is called', () => {
    const bench = createTestBench();
    const manager = bench.newManager();
    const { id } = manager.registerProject(bench.projectPath, 'Shop');
    manager.updateSettings({ alertsEnabled: false });
    manager.callForTerminal(id);
    expect(bench.alerts).toEqual([]);
  });
});
