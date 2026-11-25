import type {
  DomainEvent,
  EventEnvelope,
  HeavyWork,
  TerminalSession,
} from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import {
  fleetTotals,
  heavyWorkInOrder,
  holdersOf,
  machineBudget,
  projectOverviews,
  requestsInLine,
  startOfWeek,
  terminalsOf,
  waitingTerminals,
  weekCost,
} from './fleet.ts';
import { envelopes, FIXTURE_TIME } from './fixtures.ts';
import { timingsOf } from './timings.ts';
import { applyToTranscript, emptyTranscript } from './transcript.ts';
import {
  applyToWorkspace,
  emptyWorkspace,
  waitingCount,
  type WorkspaceState,
} from './workspace.ts';

function project(id: string, name: string): DomainEvent {
  return {
    type: 'project.registered',
    payload: { project: { id, name, path: `/repos/${id}`, createdAt: FIXTURE_TIME } },
  };
}

function session(sessionId: string, projectId: string): DomainEvent {
  return {
    type: 'session.started',
    payload: { sessionId, projectId, title: sessionId, main: false, startedAt: FIXTURE_TIME },
  };
}

function inState(
  sessionId: string,
  state: 'working' | 'waiting' | 'idle' | 'failed' | 'stopped',
): DomainEvent {
  return { type: 'session.state_changed', payload: { sessionId, state } };
}

function agent(sessionId: string, agentId: string): DomainEvent {
  return {
    type: 'agent.spawned',
    payload: {
      sessionId,
      agentId,
      toolUseId: null,
      parentAgentId: null,
      name: null,
      description: '',
      agentType: null,
      taskType: null,
      requestedModel: null,
      requestedEffort: null,
      background: true,
    },
  };
}

function turn(sessionId: string, costUsd: number): DomainEvent {
  return {
    type: 'turn.finished',
    payload: {
      sessionId,
      outcome: 'success',
      isError: false,
      result: '',
      costUsd,
      durationMs: 1,
      turns: 1,
      inputTokens: 1,
      outputTokens: 1,
    },
  };
}

function request(id: string, projectId: string, createdAt = FIXTURE_TIME): DomainEvent {
  return {
    type: 'request.created',
    payload: {
      request: { id, projectId, sessionId: 's1', text: 'Do it', attachments: [], createdAt },
    },
  };
}

function terminal(overrides: Partial<TerminalSession> = {}): TerminalSession {
  return {
    id: 't1',
    projectId: 'p1',
    directory: '/repos/p1',
    title: 'Fix the build',
    state: 'working',
    waiting: null,
    agents: [],
    startedAt: FIXTURE_TIME,
    lastActivityAt: FIXTURE_TIME,
    ...overrides,
  };
}

function seen(overrides: Partial<TerminalSession> = {}): DomainEvent {
  return { type: 'terminal.session_seen', payload: { session: terminal(overrides) } };
}

function heavy(toolUseId: string, overrides: Partial<HeavyWork> = {}): HeavyWork {
  return {
    toolUseId,
    sessionId: 's1',
    projectId: 'p1',
    agentId: null,
    label: 'Gate',
    command: 'yarn ci',
    resources: ['machine'],
    ...overrides,
  };
}

function after(events: DomainEvent[]): WorkspaceState {
  return envelopes('workspace', events).reduce(applyToWorkspace, emptyWorkspace());
}

function at(event: DomainEvent, id: number, time: string): EventEnvelope {
  return { ...event, id, at: time, stream: 'workspace' };
}

describe('how many agents run on the machine', () => {
  it('counts each working session and each subagent, over every project', () => {
    const state = after([
      project('p1', 'Shop'),
      project('p2', 'Stock'),
      session('s1', 'p1'),
      session('s2', 'p2'),
      inState('s1', 'working'),
      inState('s2', 'working'),
      agent('s1', 'a1'),
      agent('s1', 'a2'),
    ]);
    expect(machineBudget(state)).toEqual({ running: 4, limit: null, full: false });
  });

  it('a session that waits for the person does not hold a place, but its subagents do', () => {
    const state = after([
      project('p1', 'Shop'),
      session('s1', 'p1'),
      agent('s1', 'a1'),
      inState('s1', 'waiting'),
    ]);
    expect(machineBudget(state).running).toBe(1);
  });

  it('is full when what runs reaches the limit of the settings', () => {
    const state = after([
      project('p1', 'Shop'),
      session('s1', 'p1'),
      inState('s1', 'working'),
      {
        type: 'workspace.settings_changed',
        payload: { settings: { ...emptyWorkspace().settings, maxAgentsAtOnce: 1 } },
      },
    ]);
    expect(machineBudget(state)).toEqual({ running: 1, limit: 1, full: true });
  });

  it('a request waits in line in the order it was made', () => {
    const state = after([
      project('p1', 'Shop'),
      session('s1', 'p1'),
      request('r2', 'p1', '2026-11-25T12:05:00.000Z'),
      request('r1', 'p1', '2026-11-25T12:01:00.000Z'),
      request('r3', 'p1', '2026-11-25T12:09:00.000Z'),
      { type: 'request.state_changed', payload: { requestId: 'r3', state: 'running' } },
    ]);
    expect(requestsInLine(state).map((entry) => entry.id)).toEqual(['r1', 'r2']);
  });
});

describe('heavy work of the machine', () => {
  const state = after([
    project('p1', 'Shop'),
    project('p2', 'Stock'),
    { type: 'heavy.queued', payload: heavy('w1', { projectId: 'p2' }) },
    { type: 'heavy.queued', payload: heavy('w2', { resources: ['port-5433'] }) },
    { type: 'heavy.started', payload: heavy('w2', { resources: ['port-5433'] }) },
    { type: 'heavy.started', payload: heavy('w3') },
  ]);

  it('shows first what runs, then what waits', () => {
    expect(heavyWorkInOrder(state).map((work) => [work.toolUseId, work.state])).toEqual([
      ['w2', 'running'],
      ['w3', 'running'],
      ['w1', 'waiting'],
    ]);
  });

  it('names who holds what a waiting command needs', () => {
    const waiting = state.heavyWork.w1!;
    expect(holdersOf(state, waiting).map((work) => work.toolUseId)).toEqual(['w3']);
  });

  it('leaves the list when it ends, and when its project leaves the panel', () => {
    const ended = after([
      project('p1', 'Shop'),
      { type: 'heavy.started', payload: heavy('w1') },
      { type: 'heavy.finished', payload: { sessionId: 's1', toolUseId: 'w1' } },
    ]);
    expect(ended.heavyWork).toEqual({});
    const removed = after([
      project('p1', 'Shop'),
      { type: 'heavy.started', payload: heavy('w1') },
      { type: 'project.removed', payload: { projectId: 'p1' } },
    ]);
    expect(removed.heavyWork).toEqual({});
  });

  it('the time a command waited in line is not part of how long it takes', () => {
    const call = (id: string, startedAt: string): EventEnvelope[] => [
      at(
        {
          type: 'tool.started',
          payload: {
            sessionId: 's1',
            toolUseId: id,
            agentToolUseId: null,
            name: 'Bash',
            input: { command: 'yarn ci' },
          },
        },
        1,
        startedAt,
      ),
    ];
    const transcript = [
      ...call('w1', '2026-11-25T12:00:00.000Z'),
      at({ type: 'heavy.queued', payload: heavy('w1') }, 2, '2026-11-25T12:00:01.000Z'),
      at({ type: 'heavy.started', payload: heavy('w1') }, 3, '2026-11-25T12:30:00.000Z'),
      at(
        {
          type: 'tool.finished',
          payload: {
            sessionId: 's1',
            toolUseId: 'w1',
            isError: false,
            output: '',
            truncated: false,
            structured: null,
          },
        },
        4,
        '2026-11-25T12:35:00.000Z',
      ),
    ].reduce(applyToTranscript, emptyTranscript('s1'));
    expect(timingsOf([transcript])['command:yarn ci']?.typicalMs).toBe(1000 * 60 * 5);
  });

  it('a call knows it is held in line until its turn comes', () => {
    const held = [
      at(
        {
          type: 'tool.started',
          payload: {
            sessionId: 's1',
            toolUseId: 'w1',
            agentToolUseId: null,
            name: 'Bash',
            input: { command: 'yarn ci' },
          },
        },
        1,
        FIXTURE_TIME,
      ),
      at({ type: 'heavy.queued', payload: heavy('w1') }, 2, FIXTURE_TIME),
    ].reduce(applyToTranscript, emptyTranscript('s1'));
    expect(held.items[0]).toMatchObject({ kind: 'tool', heldInLine: true });
    const started = applyToTranscript(
      held,
      at({ type: 'heavy.started', payload: heavy('w1') }, 3, FIXTURE_TIME),
    );
    expect(started.items[0]).toMatchObject({ heldInLine: false, ranSince: FIXTURE_TIME });
  });
});

describe('sessions open in a terminal', () => {
  it('appear in their project, the most recent activity first', () => {
    const state = after([
      project('p1', 'Shop'),
      seen({ id: 't1', lastActivityAt: '2026-11-25T11:00:00.000Z' }),
      seen({ id: 't2', lastActivityAt: '2026-11-25T11:30:00.000Z' }),
    ]);
    expect(terminalsOf(state, 'p1').map((entry) => entry.id)).toEqual(['t2', 't1']);
    expect(terminalsOf(state, 'p2')).toEqual([]);
  });

  it('a session of a folder that is not a project of the panel is not shown', () => {
    expect(after([seen({ projectId: 'elsewhere' })]).terminals).toEqual({});
  });

  it('the one that waits for an answer counts as waiting for the person', () => {
    const asking = seen({
      state: 'waiting',
      waiting: {
        kind: 'question',
        toolName: 'AskUserQuestion',
        text: 'Which base?',
        options: ['main'],
        since: FIXTURE_TIME,
      },
    });
    const state = after([project('p1', 'Shop'), seen({ id: 't0' }), asking]);
    expect(waitingTerminals(state).map((entry) => entry.waiting.text)).toEqual(['Which base?']);
    expect(waitingCount(state)).toBe(1);
  });

  it('leaves the tree when it closes, and when its project leaves the panel', () => {
    const closed = after([
      project('p1', 'Shop'),
      seen(),
      { type: 'terminal.session_closed', payload: { terminalId: 't1' } },
    ]);
    expect(closed.terminals).toEqual({});
    const removed = after([
      project('p1', 'Shop'),
      seen(),
      { type: 'project.removed', payload: { projectId: 'p1' } },
    ]);
    expect(removed.terminals).toEqual({});
  });
});

describe('what the week cost', () => {
  const started = envelopes('workspace', [project('p1', 'Shop'), session('s1', 'p1')]).reduce(
    applyToWorkspace,
    emptyWorkspace(),
  );
  const thursday = new Date(2026, 10, 26, 15, 0, 0);
  const on = (date: Date) => date.toISOString();

  it('the week starts on monday at midnight, also when today is sunday', () => {
    expect(startOfWeek(thursday)).toEqual(new Date(2026, 10, 23));
    expect(startOfWeek(new Date(2026, 10, 29, 23, 0))).toEqual(new Date(2026, 10, 23));
    expect(startOfWeek(new Date(2026, 10, 23, 0, 0))).toEqual(new Date(2026, 10, 23));
  });

  it('adds what each turn cost since monday and leaves out what came before', () => {
    const state = [
      at(turn('s1', 7), 10, on(new Date(2026, 10, 22, 22, 0))),
      at(turn('s1', 1.5), 11, on(new Date(2026, 10, 23, 9, 0))),
      at(turn('s1', 0.5), 12, on(new Date(2026, 10, 23, 9, 40))),
      at(turn('s1', 2), 13, on(new Date(2026, 10, 26, 14, 0))),
    ].reduce(applyToWorkspace, started);
    expect(weekCost(state, 'p1', thursday)).toBeCloseTo(4);
    expect(state.sessions.s1?.costUsd).toBeCloseTo(11);
  });

  it('keeps about two weeks of costs, so the state does not grow for ever', () => {
    const state = [
      at(turn('s1', 1), 10, on(new Date(2026, 9, 1, 12, 0))),
      at(turn('s1', 1), 11, on(new Date(2026, 10, 26, 12, 0))),
    ].reduce(applyToWorkspace, started);
    expect(Object.keys(state.costs.p1 ?? {})).toHaveLength(1);
  });
});

describe('every project at a glance', () => {
  const state = after([
    project('p2', 'Stock'),
    project('p1', 'Shop'),
    session('s1', 'p1'),
    session('s2', 'p1'),
    session('s3', 'p1'),
    session('s4', 'p1'),
    session('s5', 'p2'),
    inState('s1', 'working'),
    agent('s1', 'a1'),
    inState('s2', 'waiting'),
    inState('s3', 'failed'),
    inState('s4', 'stopped'),
    request('r1', 'p1'),
    turn('s1', 2),
    turn('s5', 1),
    seen(),
  ]);
  const overviews = projectOverviews(state, new Date(FIXTURE_TIME));

  it('says what runs, what waits, what failed, what stopped and what is in line', () => {
    expect(overviews.map((overview) => overview.project.name)).toEqual(['Shop', 'Stock']);
    expect(overviews[0]).toMatchObject({
      working: 1,
      waiting: 1,
      failed: 1,
      queued: 1,
      agents: 2,
      weekCostUsd: 2,
    });
    expect(overviews[0]?.stopped.map((entry) => entry.id)).toEqual(['s4']);
    expect(overviews[0]?.terminals.map((entry) => entry.id)).toEqual(['t1']);
  });

  it('adds the agents and the week of every project', () => {
    expect(fleetTotals(overviews)).toEqual({ agents: 2, weekCostUsd: 3 });
  });
});
