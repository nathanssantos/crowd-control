import { mkdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { UsageWindow } from '@crowd-control/account-probe';
import {
  ASSISTANT_STREAM,
  DEFAULT_ASSISTANT_SETTINGS,
  type FinishedLoop,
  type Pending,
  type PersonaView,
  ROOT_ASSISTANT_ID,
  STARTING_ASSISTANT_STATUS,
  type TerminalSession,
} from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { NotFound, Refused } from './errors.ts';
import { createTestBench, MACHINE_LOGIN, type TestBench } from './testing.ts';
import { USAGE_READ_AFTER_TURN_MS } from './workspace-manager.ts';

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
      'assistant',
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

  it('a folder already registered, written another way, answers with the project it already is', () => {
    const bench = createTestBench();
    const manager = bench.newManager();
    const folder = join(bench.projectPath, 'shop');
    mkdirSync(folder);
    symlinkSync(folder, join(bench.projectPath, 'link-to-shop'));
    const first = manager.registerProject(folder, 'Shop');
    expect(manager.registerProject(`${folder}/`, 'Other')).toEqual(first);
    expect(manager.registerProject(join(bench.projectPath, 'link-to-shop'), undefined)).toEqual(
      first,
    );
    expect(Object.keys(manager.snapshot().projects)).toEqual([first.id]);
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
  it('turn one feature off without turning the others back on, and keep it after a restart', () => {
    const bench = createTestBench();
    bench.newManager().updateSettings({ features: { loops: false } });
    bench.newManager().updateSettings({ features: { assistant: false } });
    expect(bench.newManager().snapshot().settings.features).toEqual({
      loops: false,
      assistant: false,
    });
  });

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

  it('the voice switched off keeps the volume, survives a restart, and back on brings the same volume', () => {
    const bench = createTestBench();
    bench.newManager().updateSettings({ assistant: { voiceOn: true, speechVolume: 0.6 } });
    bench.newManager().updateSettings({ assistant: { voiceOn: false } });
    expect(bench.newManager().snapshot().settings.assistant).toMatchObject({
      voiceOn: false,
      speechVolume: 0.6,
    });
    bench.newManager().updateSettings({ assistant: { voiceOn: true } });
    expect(bench.newManager().snapshot().settings.assistant).toMatchObject({
      voiceOn: true,
      speechVolume: 0.6,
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
    manager.callForTerminal(id, '/repos/shop');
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
    manager.callForTerminal(id, '/repos/shop');
    expect(bench.alerts).toEqual([]);
  });
});

describe('a session of a folder that is no project', () => {
  it('calls the person by the name of its folder', () => {
    const bench = createTestBench();
    const manager = bench.newManager();
    manager.recordTerminal({ ...terminal('ignored', true), projectId: null });
    expect(manager.snapshot().terminals.t1?.projectId).toBeNull();
    manager.callForTerminal(null, '/home/person/scratch');
    expect(bench.alerts.map((alert) => alert.body)).toEqual([
      'scratch: uma sessão do terminal espera você.',
    ]);
  });
});

describe('the usage read when a turn ends', () => {
  it('reads the account of the session, at most once a minute per account', async () => {
    const bench = createTestBench();
    const manager = bench.newManager();
    manager.readUsageAfterTurn('default');
    manager.readUsageAfterTurn('default');
    await Promise.resolve();
    expect(bench.fake.asked).toEqual([null]);
    bench.clock.advance(USAGE_READ_AFTER_TURN_MS);
    manager.readUsageAfterTurn('default');
    expect(bench.fake.asked).toEqual([null, null]);
  });

  it('an unknown account, or none, reads nothing', () => {
    const bench = createTestBench();
    const manager = bench.newManager();
    manager.readUsageAfterTurn(null);
    manager.readUsageAfterTurn('removed');
    expect(bench.fake.asked).toEqual([]);
  });

  it('the regular reading counts as the reading of the minute', async () => {
    const bench = createTestBench();
    const manager = bench.newManager();
    await manager.refreshAccounts();
    manager.readUsageAfterTurn('default');
    expect(bench.fake.asked).toEqual([null]);
  });
});

describe('a reopen the extension reports', () => {
  it('is recorded on the session, moves it to the new account and calls nobody', () => {
    const bench = createTestBench();
    const manager = bench.newManager();
    const { id } = manager.registerProject(bench.projectPath, 'Shop');
    const { account } = manager.addAccount('Home');
    manager.recordTerminal({ ...terminal(id), accountId: 'default' });
    manager.recordAccountChange('t1', {
      fromAccountId: 'default',
      toAccountId: account.id,
      reason: 'session_near_limit',
    });
    expect(manager.snapshot().terminals.t1).toMatchObject({
      accountId: account.id,
      accountChange: { fromAccountId: 'default', toAccountId: account.id },
    });
    expect(bench.alerts).toEqual([]);
  });

  it('to an account the service does not know is not found', () => {
    const bench = createTestBench();
    const manager = bench.newManager();
    expect(() => {
      manager.recordAccountChange('t1', {
        fromAccountId: 'default',
        toAccountId: 'nobody',
        reason: 'limit_reached',
      });
    }).toThrow(NotFound);
  });
});

describe('every account at the limit', () => {
  const reached = (utilization: number): UsageWindow[] => [
    { limitType: 'five_hour', label: null, utilization, resetsAt: '2026-11-25T17:00:00.000Z' },
  ];

  it('rings once when it happens, not again while it lasts, and again after it stopped', async () => {
    const bench = createTestBench();
    const manager = bench.newManager();
    const { id } = manager.registerProject(bench.projectPath, 'Shop');
    bench.fake.signedIn.set(MACHINE_LOGIN, {
      organization: null,
      plan: 'max',
      email: null,
      authentication: null,
    });
    manager.recordTerminal(terminal(id));
    bench.fake.usage.set(MACHINE_LOGIN, reached(1));
    await manager.checkAccount('default');
    const exhausted = 'Crowd Control: todas as contas chegaram ao limite.';
    expect(bench.alerts.map((alert) => alert.body)).toEqual([exhausted]);
    manager.recordTerminal({ ...terminal(id), title: 'still at the limit' });
    expect(bench.alerts).toHaveLength(1);
    bench.fake.usage.set(MACHINE_LOGIN, reached(0.3));
    await manager.checkAccount('default');
    bench.fake.usage.set(MACHINE_LOGIN, reached(1));
    await manager.checkAccount('default');
    expect(bench.alerts.map((alert) => alert.body)).toEqual([exhausted, exhausted]);
  });

  it('with no live session nothing rings, and a restart does not ring for what was already true', async () => {
    const bench = createTestBench();
    const manager = bench.newManager();
    const { id } = manager.registerProject(bench.projectPath, 'Shop');
    bench.fake.signedIn.set(MACHINE_LOGIN, {
      organization: null,
      plan: 'max',
      email: null,
      authentication: null,
    });
    bench.fake.usage.set(MACHINE_LOGIN, reached(1));
    await manager.checkAccount('default');
    expect(bench.alerts).toEqual([]);
    manager.recordTerminal(terminal(id));
    expect(bench.alerts).toHaveLength(1);
    const restarted = bench.newManager();
    restarted.recordTerminal({ ...terminal(id), title: 'again' });
    expect(bench.alerts).toHaveLength(1);
  });

  it('with the alerts turned off it rings nothing', async () => {
    const bench = createTestBench();
    const manager = bench.newManager();
    const { id } = manager.registerProject(bench.projectPath, 'Shop');
    manager.updateSettings({ alertsEnabled: false });
    bench.fake.signedIn.set(MACHINE_LOGIN, {
      organization: null,
      plan: 'max',
      email: null,
      authentication: null,
    });
    bench.fake.usage.set(MACHINE_LOGIN, reached(1));
    await manager.checkAccount('default');
    manager.recordTerminal(terminal(id));
    expect(bench.alerts).toEqual([]);
  });
});

describe('a loop ledger that changed', () => {
  it('is recorded as an event for a known project only', () => {
    const bench = createTestBench();
    const manager = bench.newManager();
    const { id } = manager.registerProject(bench.projectPath, 'Shop');
    const before = manager.snapshot().lastEventId;
    manager.recordLoopChanged(id, 'epic-9');
    manager.recordLoopChanged('gone', 'epic-9');
    expect(manager.snapshot().lastEventId).toBe(before + 1);
  });
});

describe('the assistant in the workspace', () => {
  const persona: PersonaView = {
    path: '/data/assistant/persona.md',
    honesty: 90,
    humor: 75,
    loadedAt: SEEN_AT,
    problem: null,
    identity: {},
  };

  it('a change of one setting of the assistant keeps the others, and an older value is the before', () => {
    const bench = createTestBench();
    const manager = bench.newManager();
    manager.updateSettings({ assistant: { name: 'Case' } });
    manager.updateSettings({ assistant: { wakeByVoice: true } });
    expect(manager.snapshot().settings.assistant).toEqual({
      ...DEFAULT_ASSISTANT_SETTINGS,
      name: 'Case',
      wakeByVoice: true,
    });
    const changes = bench.store
      .readAfter(0)
      .flatMap((event) =>
        event.type === 'workspace.settings_changed' ? [event.payload.settings.assistant] : [],
      );
    expect(changes.map((assistant) => [assistant?.name, assistant?.wakeByVoice])).toEqual([
      ['Case', false],
      ['Case', true],
    ]);
  });

  it('a change of other settings leaves the assistant as it was', () => {
    const bench = createTestBench();
    const manager = bench.newManager();
    manager.updateSettings({ alertsEnabled: false });
    expect(manager.snapshot().settings.assistant).toBeUndefined();
  });

  it('the same status twice is recorded once, on the stream of the assistant', () => {
    const bench = createTestBench();
    const manager = bench.newManager();
    const status = { ...STARTING_ASSISTANT_STATUS, state: 'idle' as const, reason: null };
    manager.recordAssistantStatus(status);
    manager.recordAssistantStatus(status);
    expect(bench.store.readStream(ASSISTANT_STREAM, 0)).toHaveLength(1);
  });

  it('a persona read again with the same content is not recorded again', () => {
    const bench = createTestBench();
    const manager = bench.newManager();
    manager.recordPersona(persona);
    manager.recordPersona({ ...persona, loadedAt: '2026-11-25T13:00:00.000Z' });
    manager.recordPersona({ ...persona, humor: 60 });
    expect(bench.store.readStream(ASSISTANT_STREAM, 0)).toHaveLength(2);
  });

  it('the captions of a conversation survive a restart of the service', () => {
    const bench = createTestBench();
    bench.newManager().recordAssistantCaption({
      id: 'u1',
      assistantId: ROOT_ASSISTANT_ID,
      role: 'person',
      text: 'oi',
      at: SEEN_AT,
      voiced: 0,
      cut: false,
      outcome: 'done',
    });
    expect(
      bench
        .newManager()
        .snapshot()
        .assistant?.captions.map((caption) => caption.text),
    ).toEqual(['oi']);
  });
});
