import type { AttentionResolution, DomainEvent } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import {
  agentSpawned,
  ask,
  bashStarted,
  fleetBench,
  settled,
  toolFinished,
  turnFinished,
} from './fleet-testing.ts';

const PANEL_FILE = {
  heavyWork: [
    { label: 'Gate', command: 'yarn ci' },
    { label: 'Smoke', command: 'yarn e2e', resources: ['port-8099'] },
  ],
};

function twoSessions(panelFile: object = PANEL_FILE) {
  const setup = fleetBench(panelFile);
  const { bench, manager, projectId, otherProjectId } = setup;
  const shop = ask(manager, projectId).sessionId;
  const stock = ask(manager, otherProjectId).sessionId;
  const handlers = bench.fake.started.map((session) => session.options.handlers);
  const entered: string[] = [];
  const notes: (string | null)[] = [];
  const run = (
    index: number,
    toolUseId: string,
    command: string,
    options: { agentId?: string; signal?: AbortSignal; toolName?: string } = {},
  ) =>
    handlers[index]!.onToolAboutToRun!(
      {
        toolUseId,
        toolName: options.toolName ?? 'Bash',
        agentId: options.agentId ?? null,
        input: { command },
      },
      options.signal ?? new AbortController().signal,
    ).then((note) => {
      entered.push(toolUseId);
      notes.push(note);
    });
  const emit = (index: number, event: DomainEvent) => {
    handlers[index]!.onEvent(event);
  };
  return { ...setup, shop, stock, handlers, entered, notes, run, emit };
}

describe('heavy commands of sessions of different projects', () => {
  it('the second one is held until the first one ends, and the panel shows both', async () => {
    const { manager, shop, entered, run, emit, projectId, otherProjectId } = twoSessions();
    emit(0, bashStarted(shop, 'gate-shop', 'yarn ci'));
    void run(0, 'gate-shop', 'cd web && yarn ci');
    void run(1, 'gate-stock', 'yarn ci');
    await settled();
    expect(entered).toEqual(['gate-shop']);
    expect(manager.snapshot().heavyWork).toMatchObject({
      'gate-shop': { state: 'running', projectId, label: 'Gate', command: 'cd web && yarn ci' },
      'gate-stock': { state: 'waiting', projectId: otherProjectId, resources: ['machine'] },
    });
    emit(0, toolFinished(shop, 'gate-shop'));
    await settled();
    expect(entered).toEqual(['gate-shop', 'gate-stock']);
    expect(Object.keys(manager.snapshot().heavyWork)).toEqual(['gate-stock']);
  });

  it('commands that need different things do not wait for each other', async () => {
    const { entered, run } = twoSessions();
    void run(0, 'gate', 'yarn ci');
    void run(1, 'smoke', 'yarn e2e');
    await settled();
    expect(entered).toEqual(['gate', 'smoke']);
  });

  it('a command that is not heavy, another tool and a project that declares nothing never wait', async () => {
    const { manager, entered, run } = twoSessions();
    void run(0, 'gate', 'yarn ci');
    void run(1, 'list', 'ls');
    void run(1, 'read', 'yarn ci', { toolName: 'Read' });
    await settled();
    expect([...entered].sort()).toEqual(['gate', 'list', 'read']);
    expect(Object.keys(manager.snapshot().heavyWork)).toEqual(['gate']);
    const undeclared = twoSessions({});
    void undeclared.run(0, 'a', 'yarn ci');
    void undeclared.run(1, 'b', 'yarn ci');
    await settled();
    expect([...undeclared.entered].sort()).toEqual(['a', 'b']);
  });

  it('a command sent to the background holds its place until it ends there', async () => {
    const { shop, entered, run, emit } = twoSessions();
    emit(0, bashStarted(shop, 'gate-shop', 'yarn ci', true));
    void run(0, 'gate-shop', 'yarn ci');
    void run(1, 'gate-stock', 'yarn ci');
    emit(0, {
      type: 'background.started',
      payload: {
        sessionId: shop,
        taskId: 'b1',
        toolUseId: 'gate-shop',
        description: 'gate',
        taskType: 'local_bash',
      },
    });
    emit(0, toolFinished(shop, 'gate-shop'));
    emit(0, turnFinished(shop));
    await settled();
    expect(entered).toEqual(['gate-shop']);
    emit(0, {
      type: 'background.finished',
      payload: { sessionId: shop, taskId: 'b1', status: 'completed', summary: '' },
    });
    await settled();
    expect(entered).toEqual(['gate-shop', 'gate-stock']);
  });

  it('a background command the engine never reported gives its place back at the end of the turn', async () => {
    const { shop, entered, run, emit } = twoSessions();
    emit(0, bashStarted(shop, 'gate-shop', 'yarn ci', true));
    void run(0, 'gate-shop', 'yarn ci');
    void run(1, 'gate-stock', 'yarn ci');
    emit(0, toolFinished(shop, 'gate-shop'));
    await settled();
    expect(entered).toEqual(['gate-shop']);
    emit(0, turnFinished(shop));
    await settled();
    expect(entered).toEqual(['gate-shop', 'gate-stock']);
  });

  it('a command of a subagent gives its place back when the subagent ends', async () => {
    const { shop, entered, run, emit } = twoSessions();
    emit(0, agentSpawned(shop, 'a1'));
    void run(0, 'gate-shop', 'yarn ci', { agentId: 'a1' });
    void run(1, 'gate-stock', 'yarn ci');
    await settled();
    emit(0, {
      type: 'agent.finished',
      payload: { sessionId: shop, agentId: 'a1', status: 'completed', summary: '' },
    });
    await settled();
    expect(entered).toEqual(['gate-shop', 'gate-stock']);
  });

  it('a session that closes gives its place back', async () => {
    const { bench, entered, run } = twoSessions();
    void run(0, 'gate-shop', 'yarn ci');
    void run(1, 'gate-stock', 'yarn ci');
    await settled();
    bench.fake.started[0]!.options.handlers.onClosed();
    await settled();
    expect(entered).toEqual(['gate-shop', 'gate-stock']);
  });

  it('an interrupted call leaves the line', async () => {
    const { manager, run, entered } = twoSessions();
    const interrupted = new AbortController();
    void run(0, 'gate-shop', 'yarn ci');
    void run(1, 'gate-stock', 'yarn ci', { signal: interrupted.signal });
    await settled();
    interrupted.abort();
    await settled();
    expect(Object.keys(manager.snapshot().heavyWork)).toEqual(['gate-shop']);
    expect(entered).toContain('gate-stock');
  });

  it('a secret in the command is masked in what the panel records', async () => {
    const { manager, run } = twoSessions();
    void run(0, 'gate', 'API_TOKEN=abc123 yarn ci');
    await settled();
    expect(JSON.stringify(manager.snapshot().heavyWork)).not.toContain('abc123');
  });

  it('the agent is told how long it waited, only when it waited for real', async () => {
    const { bench, shop, notes, run, emit } = twoSessions();
    emit(0, bashStarted(shop, 'gate-shop', 'yarn ci'));
    void run(0, 'gate-shop', 'yarn ci');
    void run(1, 'gate-stock', 'yarn ci');
    await settled();
    bench.clock.advance(1000 * 60 * 5);
    emit(0, toolFinished(shop, 'gate-shop'));
    await settled();
    expect(notes[0]).toBeNull();
    expect(notes[1]).toContain('5 min');
  });
});

describe('a heavy command that asks for permission', () => {
  function permission(toolUseId: string) {
    return {
      requestId: `permission-${toolUseId}`,
      origin: 'ask' as const,
      toolName: 'Bash',
      toolUseId,
      agentId: null,
      title: '',
      description: '',
      reason: null,
      input: { command: 'yarn ci' },
      questions: [],
      canRemember: false,
      startsOnDecline: false,
    };
  }

  it('does not hold the machine while the person has not answered', async () => {
    const { manager, handlers, entered, run, emit, stock } = twoSessions();
    void run(0, 'gate-shop', 'yarn ci');
    await settled();
    let answer: AttentionResolution | null = null;
    void handlers[0]!.onPermissionRequest(permission('gate-shop')).then((resolution) => {
      answer = resolution;
    });
    void run(1, 'gate-stock', 'yarn ci');
    await settled();
    expect(entered).toEqual(['gate-shop', 'gate-stock']);
    const [attentionId] = Object.keys(manager.snapshot().attention);
    manager.resolveAttention(attentionId!, { decision: 'allow', remember: false, answers: {} });
    await settled();
    expect(answer).toBeNull();
    expect(manager.snapshot().heavyWork['gate-shop']?.state).toBe('waiting');
    emit(1, toolFinished(stock, 'gate-stock'));
    await settled();
    expect(answer).toMatchObject({ decision: 'allow' });
    expect(manager.snapshot().heavyWork['gate-shop']?.state).toBe('running');
  });

  it('denied, it does not go back to the line', async () => {
    const { manager, handlers, run } = twoSessions();
    void run(0, 'gate-shop', 'yarn ci');
    await settled();
    const asked = handlers[0]!.onPermissionRequest(permission('gate-shop'));
    const [attentionId] = Object.keys(manager.snapshot().attention);
    manager.resolveAttention(attentionId!, { decision: 'deny', message: '' });
    expect(await asked).toMatchObject({ decision: 'deny' });
    expect(manager.snapshot().heavyWork).toEqual({});
  });
});

describe('what a session is told about heavy work', () => {
  it('the commands, what each needs, and to just run them', () => {
    const { bench, manager, projectId } = fleetBench(PANEL_FILE);
    ask(manager, projectId);
    const { instructions } = bench.fake.latest().options;
    expect(instructions).toContain('Gate: `yarn ci` (needs machine)');
    expect(instructions).toContain('Smoke: `yarn e2e` (needs port-8099)');
    expect(instructions).toContain('Never sleep, poll, retry');
  });

  it('nothing, when the project declares nothing or its file cannot be read', () => {
    const plain = fleetBench();
    ask(plain.manager, plain.projectId);
    expect(plain.bench.fake.latest().options.instructions).not.toContain('heavy work');
    const broken = fleetBench({ heavyWork: 'all of it' });
    ask(broken.manager, broken.projectId);
    expect(broken.bench.fake.latest().options.instructions).not.toContain('heavy work');
  });
});
