import type { AttentionItem, LoopLedger } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { FIXTURE_TIME } from './fixtures.ts';
import {
  flowLanes,
  flowSummary,
  loopFlow,
  loopsInOrder,
  loopStatus,
  loopWaitsForPerson,
  loopName,
  openLoopQuestions,
  SESSION_LANES,
  sessionFlow,
  wavesOf,
} from './flow.ts';
import type { AgentTask } from './tasks.ts';
import {
  type AgentNode,
  emptyTranscript,
  type TranscriptItem,
  type TranscriptState,
} from './transcript.ts';

function at(seconds: number): string {
  return new Date(Date.parse(FIXTURE_TIME) + seconds * 1000).toISOString();
}

function agent(
  id: string,
  startedAt: number,
  finishedAt: number | null,
  extra: Partial<AgentNode> = {},
): AgentNode {
  return {
    id,
    toolUseId: `tool-${id}`,
    parentAgentId: null,
    name: id,
    ordinal: 1,
    typeOrdinal: 1,
    description: `Work of ${id}`,
    agentType: 'general-purpose',
    taskType: 'local_agent',
    model: 'opus',
    modelObserved: true,
    effort: 'high',
    effortObserved: true,
    background: false,
    status: finishedAt === null ? 'running' : 'completed',
    startedAt: at(startedAt),
    finishedAt: finishedAt === null ? null : at(finishedAt),
    totalTokens: 0,
    toolUses: 0,
    durationMs: 0,
    lastToolName: null,
    summary: null,
    report: null,
    ...extra,
  };
}

function task(id: string, status: AgentTask['status'], blockedBy: string[] = []): AgentTask {
  return { id, subject: `Task ${id}`, activeForm: `Doing ${id}`, status, blockedBy };
}

function skillCall(id: string, skill: string, seconds: number): TranscriptItem {
  return {
    kind: 'tool',
    id,
    at: at(seconds),
    name: 'Skill',
    input: { skill },
    agentToolUseId: null,
    status: 'done',
    output: '',
    truncated: false,
    finishedAt: at(seconds),
  };
}

function turn(seconds: number): TranscriptItem {
  return {
    kind: 'turn',
    id: `turn-${String(seconds)}`,
    at: at(seconds),
    outcome: 'success',
    isError: false,
    result: '',
    costUsd: 0,
    durationMs: 0,
  };
}

function transcript(parts: Partial<TranscriptState>): TranscriptState {
  return { ...emptyTranscript('s1'), ...parts };
}

function agentsById(agents: AgentNode[]): Record<string, AgentNode> {
  return Object.fromEntries(
    agents.map((node, index) => [node.id, { ...node, ordinal: index + 1 }]),
  );
}

function pending(agentId: string | null): AttentionItem {
  return {
    id: `a-${agentId ?? 'main'}`,
    kind: 'permission',
    sessionId: 's1',
    projectId: 'p1',
    toolName: 'Bash',
    toolUseId: 't1',
    agentId,
    asker: { agentId, name: 'Agent', agentType: null, model: null, effort: null },
    title: 'Run a command',
    description: '',
    input: {},
    questions: [],
    canRemember: false,
    startsOnDecline: false,
    createdAt: FIXTURE_TIME,
  };
}

function stateOf(flow: ReturnType<typeof sessionFlow>, id: string) {
  return flow.nodes.find((node) => node.id === id)?.state;
}

describe('the flow of a session', () => {
  it('the task list becomes steps: done, ready to start and still waiting on another', () => {
    const flow = sessionFlow(
      transcript({
        tasks: [task('1', 'completed'), task('2', 'pending', ['1']), task('3', 'pending', ['2'])],
      }),
      [],
    );
    expect(flow.nodes.map((node) => [node.id, node.state, node.lane])).toEqual([
      ['task:1', 'done', SESSION_LANES.steps],
      ['task:2', 'ready', SESSION_LANES.steps],
      ['task:3', 'pending', SESSION_LANES.steps],
    ]);
    expect(flow.edges).toEqual([
      { from: 'task:1', to: 'task:2', kind: 'needs' },
      { from: 'task:2', to: 'task:3', kind: 'needs' },
    ]);
  });

  it('the step in progress waits for the person while the main agent has a pending item', () => {
    const state = transcript({ tasks: [task('1', 'in_progress')] });
    expect(stateOf(sessionFlow(state, []), 'task:1')).toBe('running');
    expect(stateOf(sessionFlow(state, [pending(null)]), 'task:1')).toBe('waiting');
  });

  it('a pending item of another session does not change this flow', () => {
    const state = transcript({ tasks: [task('1', 'in_progress')] });
    const other = { ...pending(null), sessionId: 's2' };
    expect(stateOf(sessionFlow(state, [other]), 'task:1')).toBe('running');
  });

  it('each skill is a step that closes when the next one starts, and that end is assumed', () => {
    const flow = sessionFlow(
      transcript({ items: [skillCall('k1', 'implement', 1), skillCall('k2', 'review', 5)] }),
      [],
    );
    expect(
      flow.nodes.map((node) => [node.label, node.state, node.certainty, node.endedAt]),
    ).toEqual([
      ['/implement', 'done', 'assumed', at(5)],
      ['/review', 'running', 'assumed', null],
    ]);
    expect(flow.edges).toEqual([{ from: 'skill:k1', to: 'skill:k2', kind: 'then' }]);
  });

  it('the end of the turn closes the last skill', () => {
    const flow = sessionFlow(transcript({ items: [skillCall('k1', 'deliver', 1), turn(9)] }), []);
    expect(flow.nodes.map((node) => [node.state, node.endedAt])).toEqual([['done', at(9)]]);
  });

  it('the end of a turn does not close a skill while an agent it launched still works', () => {
    const reviewing = transcript({
      items: [skillCall('k1', 'review', 1), turn(9)],
      agents: agentsById([agent('r1', 5, null)]),
    });
    expect(stateOf(sessionFlow(reviewing, []), 'skill:k1')).toBe('running');
    const finished = transcript({
      items: [skillCall('k1', 'review', 1), turn(9)],
      agents: agentsById([agent('r1', 5, 8)]),
    });
    expect(stateOf(sessionFlow(finished, []), 'skill:k1')).toBe('done');
  });

  it('a turn that ended before the skill started does not close it', () => {
    const flow = sessionFlow(transcript({ items: [turn(1), skillCall('k1', 'deliver', 4)] }), []);
    expect(flow.nodes.map((node) => node.state)).toEqual(['running']);
  });

  it('a slash command typed by the person is a skill step too', () => {
    const typed: TranscriptItem = {
      kind: 'user',
      id: 'u1',
      at: at(1),
      text: '/workflow-loop ABC-123',
      attachments: [],
      requestId: null,
    };
    const flow = sessionFlow(transcript({ items: [typed] }), []);
    expect(flow.nodes.map((node) => [node.label, node.kind, node.refs])).toEqual([
      ['/workflow-loop', 'skill', { messageId: 'u1' }],
    ]);
  });

  it('a skill called inside a subagent is not a step of the session', () => {
    const inside = { ...skillCall('k1', 'review', 1), agentToolUseId: 'tool-a' };
    expect(sessionFlow(transcript({ items: [inside] }), []).nodes).toEqual([]);
  });

  it('a running skill waits for the person when no task is in progress', () => {
    const state = transcript({ items: [skillCall('k1', 'deliver', 1)] });
    expect(stateOf(sessionFlow(state, [pending(null)]), 'skill:k1')).toBe('waiting');
  });

  it('reviewers that ran together are parallel, and the one that came after them is next', () => {
    const reviewers = [agent('r1', 10, 40), agent('r2', 11, 35), agent('r3', 12, 50)];
    const lead = agent('lead', 55, null);
    const flow = sessionFlow(
      transcript({
        items: [skillCall('k1', 'review', 1)],
        agents: agentsById([...reviewers, lead]),
      }),
      [],
    );
    expect(wavesOf([...reviewers, lead]).map((wave) => wave.map((node) => node.id))).toEqual([
      ['r1', 'r2', 'r3'],
      ['lead'],
    ]);
    expect(flow.edges).toEqual([
      { from: 'skill:k1', to: 'agent:r1', kind: 'then' },
      { from: 'skill:k1', to: 'agent:r2', kind: 'then' },
      { from: 'skill:k1', to: 'agent:r3', kind: 'then' },
      { from: 'agent:r1', to: 'agent:lead', kind: 'then' },
      { from: 'agent:r2', to: 'agent:lead', kind: 'then' },
      { from: 'agent:r3', to: 'agent:lead', kind: 'then' },
    ]);
    expect(stateOf(flow, 'agent:lead')).toBe('running');
    expect(stateOf(flow, 'agent:r1')).toBe('done');
  });

  it('an agent that started while another still ran is in the same wave', () => {
    const waves = wavesOf([agent('a', 0, null), agent('b', 30, 40)]);
    expect(waves.map((wave) => wave.map((node) => node.id))).toEqual([['a', 'b']]);
  });

  it('an agent with a pending item waits for the person', () => {
    const flow = sessionFlow(transcript({ agents: agentsById([agent('a', 0, null)]) }), [
      pending('a'),
    ]);
    expect(stateOf(flow, 'agent:a')).toBe('waiting');
  });

  it('an agent started by another agent sits inside it', () => {
    const child = agent('child', 5, null, { parentAgentId: 'parent' });
    const flow = sessionFlow(
      transcript({ agents: agentsById([agent('parent', 0, null), child]) }),
      [],
    );
    expect(flow.nodes.map((node) => [node.id, node.parentId])).toEqual([
      ['agent:parent', null],
      ['agent:child', 'agent:parent'],
    ]);
    expect(flow.edges).toEqual([]);
  });

  it('a watcher left in the background has its own lane, running until it ends', () => {
    const watcher = {
      id: 'w1',
      toolUseId: 'tool-1',
      description: 'Watch my open reviews',
      taskType: 'local_bash',
      status: 'running' as const,
      startedAt: at(1),
      finishedAt: null,
      summary: '',
      needsRelaunch: false,
    };
    const flow = sessionFlow(transcript({ background: { w1: watcher } }), []);
    expect(flow.nodes).toMatchObject([
      {
        id: 'background:w1',
        label: 'Watch my open reviews',
        lane: SESSION_LANES.background,
        state: 'running',
        refs: { toolUseId: 'tool-1' },
      },
    ]);
  });

  it('failed and stopped agents keep their own state', () => {
    const flow = sessionFlow(
      transcript({
        agents: agentsById([
          agent('f', 0, 5, { status: 'failed' }),
          agent('s', 6, 9, { status: 'stopped', name: null }),
        ]),
      }),
      [],
    );
    expect(flow.nodes.map((node) => [node.state, node.label, node.detail])).toEqual([
      ['failed', 'f', 'Work of f'],
      ['skipped', 'Work of s', null],
    ]);
  });
});

const LEDGER: LoopLedger = {
  schemaVersion: 1,
  scope: 'epic-9',
  title: 'epic-9 — Supplier form',
  status: 'RUNNING',
  mode: 'balanced',
  limits: { devTotal: 5, devPerLane: 1, reviewers: 5 },
  startedAt: FIXTURE_TIME,
  endedAt: null,
  lastTick: FIXTURE_TIME,
  reportUrl: null,
  items: [
    { number: '1', title: 'Survey', state: 'done', lane: 'docs', deps: [], badDeps: [] },
    { number: '2', title: 'API', state: 'in progress', lane: 'back', deps: ['1'], badDeps: [] },
    { number: '3', title: 'Screen', state: 'open', lane: 'front', deps: ['1'], badDeps: [] },
    { number: '4', title: 'Docs', state: 'open', lane: 'docs', deps: ['2', '3'], badDeps: [] },
    {
      number: '5',
      title: 'Fixes',
      state: 'blocked: waits for design',
      lane: 'front',
      deps: ['3'],
      badDeps: [],
    },
    { number: '6', title: 'Old idea', state: 'dropped', lane: '', deps: [], badDeps: [] },
    { number: '7', title: 'Orphan', state: 'open', lane: 'front', deps: ['99'], badDeps: [] },
  ],
  ready: ['3'],
  stuck: { '7': ['depende do item 99, que não existe'] },
  unreadableLines: 0,
  questions: [
    { text: 'Which centre?', blocking: true, askedAt: FIXTURE_TIME, answeredAt: null },
    { text: 'Old one', blocking: false, askedAt: FIXTURE_TIME, answeredAt: FIXTURE_TIME },
  ],
};

describe('the flow of a loop', () => {
  const flow = loopFlow(LEDGER);

  it('each item keeps the state the loop recorded, and what can start now comes from the loop', () => {
    expect(
      flow.nodes.map((node) => [node.refs.itemNumber, node.state, node.lane, node.detail]),
    ).toEqual([
      ['1', 'done', 'docs', null],
      ['2', 'running', 'back', null],
      ['3', 'ready', 'front', null],
      ['4', 'pending', 'docs', null],
      ['5', 'blocked', 'front', 'waits for design'],
      ['6', 'skipped', null, null],
      ['7', 'blocked', 'front', 'depende do item 99, que não existe'],
    ]);
    expect(flow.nodes.every((node) => node.certainty === 'confirmed')).toBe(true);
  });

  it('a dependency becomes an arrow, and one that points to a missing item draws none', () => {
    expect(flow.edges).toEqual([
      { from: 'item:1', to: 'item:2', kind: 'needs' },
      { from: 'item:1', to: 'item:3', kind: 'needs' },
      { from: 'item:2', to: 'item:4', kind: 'needs' },
      { from: 'item:3', to: 'item:4', kind: 'needs' },
      { from: 'item:3', to: 'item:5', kind: 'needs' },
    ]);
  });

  it('the summary counts each state once', () => {
    expect(flowSummary(flow)).toMatchObject({
      total: 7,
      done: 1,
      running: 1,
      ready: 1,
      pending: 1,
      blocked: 2,
      skipped: 1,
    });
  });

  it('the lanes come in the order the loop lists them', () => {
    expect(flowLanes(flow)).toEqual(['docs', 'back', 'front', null]);
  });

  it('the questions still open are the ones without an answer', () => {
    expect(openLoopQuestions(LEDGER).map((question) => question.text)).toEqual(['Which centre?']);
  });
});

describe('the state of a loop as the person should read it', () => {
  const NOW = new Date('2026-11-25T12:00:00.000Z');
  const A_MINUTE_AGO = '2026-11-25T11:59:00.000Z';
  const TEN_MINUTES_AGO = '2026-11-25T11:50:00.000Z';
  const A_MONTH_AGO = '2026-10-27T12:00:00.000Z';
  const NINE_DAYS_AGO = '2026-11-16T12:00:00.000Z';

  function state(
    status: string | null,
    lastTick: string | null,
    updatedAt = lastTick ?? A_MINUTE_AGO,
  ) {
    return loopStatus({ status, lastTick, updatedAt, liveTickSeconds: 360 }, NOW);
  }

  it('a loop marked as running is running only while its heartbeat is recent', () => {
    expect(state('RUNNING', A_MINUTE_AGO).kind).toBe('running');
    expect(state('RUNNING', TEN_MINUTES_AGO)).toMatchObject({
      kind: 'stalled',
      since: TEN_MINUTES_AGO,
    });
    expect(state('RUNNING', A_MONTH_AGO)).toMatchObject({ kind: 'stalled', since: A_MONTH_AGO });
  });

  it('a running loop with no heartbeat at all is stalled', () => {
    expect(loopStatus({ status: 'RUNNING', lastTick: null }, NOW).kind).toBe('stalled');
  });

  it('the limit of the heartbeat is the one the skill declares', () => {
    const loop = { status: 'RUNNING', lastTick: TEN_MINUTES_AGO, updatedAt: TEN_MINUTES_AGO };
    expect(loopStatus({ ...loop, liveTickSeconds: 3600 }, NOW).kind).toBe('running');
    expect(loopStatus(loop, NOW).kind).toBe('stalled');
  });

  it('a paused loop waits for the person while it is recent, and is just paused when it is old', () => {
    expect(state('PAUSED', NINE_DAYS_AGO)).toMatchObject({ kind: 'waiting', since: NINE_DAYS_AGO });
    expect(state('PAUSED', A_MONTH_AGO)).toMatchObject({ kind: 'paused', since: A_MONTH_AGO });
    expect(loopWaitsForPerson({ status: 'PAUSED', lastTick: NINE_DAYS_AGO }, NOW)).toBe(true);
    expect(loopWaitsForPerson({ status: 'PAUSED', lastTick: A_MONTH_AGO }, NOW)).toBe(false);
    expect(loopWaitsForPerson({ status: 'RUNNING', lastTick: A_MINUTE_AGO }, NOW)).toBe(false);
  });

  it('a loop closed with a note after the word is still done', () => {
    expect(state('DONE', A_MONTH_AGO).kind).toBe('done');
    expect(state('DONE (PR #134 em rascunho; cards andam depois)', A_MONTH_AGO).kind).toBe('done');
  });

  it('a planned loop reads the same in either language and in any case', () => {
    expect(state('PLANEJADO', null).kind).toBe('planned');
    expect(state('planned', null).kind).toBe('planned');
  });

  it('a loop without the field has no state, and an unknown word is shown in sentence case', () => {
    expect(state(null, null)).toEqual({ kind: 'none', since: null, text: null });
    expect(state('  ', null).kind).toBe('none');
    expect(state('AGUARDANDO DEPLOY', null)).toEqual({
      kind: 'other',
      since: null,
      text: 'Aguardando deploy',
    });
  });

  it('the list puts first what waits for the person, then what runs, and what is done last', () => {
    const loop = (
      scope: string,
      status: string | null,
      lastTick: string | null,
      updatedAt: string,
    ) => ({
      scope,
      status,
      lastTick,
      updatedAt,
      liveTickSeconds: 360,
    });
    const ordered = loopsInOrder(
      [
        loop('done', 'DONE', A_MONTH_AGO, A_MINUTE_AGO),
        loop('old-pause', 'PAUSED', A_MONTH_AGO, A_MONTH_AGO),
        loop('stalled', 'RUNNING', A_MONTH_AGO, A_MONTH_AGO),
        loop('planned', 'PLANEJADO', null, A_MONTH_AGO),
        loop('running', 'RUNNING', A_MINUTE_AGO, A_MINUTE_AGO),
        loop('waiting', 'PAUSED', NINE_DAYS_AGO, NINE_DAYS_AGO),
        loop('nothing', null, null, A_MONTH_AGO),
      ],
      NOW,
    );
    expect(ordered.map((entry) => entry.scope)).toEqual([
      'waiting',
      'running',
      'stalled',
      'planned',
      'old-pause',
      'nothing',
      'done',
    ]);
  });
});

describe('the questions of a loop that wait for the person', () => {
  const note = {
    text: 'Closed by the user; a build waits',
    pauseNote: true,
    blocking: true,
    askedAt: FIXTURE_TIME,
    answeredAt: null,
  };
  const asked = {
    text: 'Which cloud?',
    blocking: true,
    askedAt: FIXTURE_TIME,
    answeredAt: null,
  };

  it('the note the skill writes when it pauses gives way to a question that was really asked', () => {
    expect(openLoopQuestions({ questions: [note, asked] })).toEqual([asked]);
  });

  it('with no other question, the note is what the person sees', () => {
    expect(openLoopQuestions({ questions: [note] })).toEqual([note]);
  });

  it('an answered question does not wait', () => {
    expect(openLoopQuestions({ questions: [{ ...asked, answeredAt: FIXTURE_TIME }] })).toEqual([]);
  });

  it('the name of a loop does not repeat its key', () => {
    expect(loopName({ scope: 'epic-9', title: 'epic-9 — Supplier form' })).toBe('Supplier form');
    expect(loopName({ scope: 'epic-9', title: 'epic-9: Supplier form' })).toBe('Supplier form');
    expect(loopName({ scope: 'epic-9', title: 'Supplier form' })).toBe('Supplier form');
  });
});
