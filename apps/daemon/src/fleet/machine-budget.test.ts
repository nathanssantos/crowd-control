import { describe, expect, it } from 'vitest';
import { TINY_PNG_BASE64 } from '../testing.ts';
import { agentSpawned, ask, fleetBench, settled, turnFinished } from './fleet-testing.ts';

function handlersOf(bench: ReturnType<typeof fleetBench>['bench'], index: number) {
  return bench.fake.started[index]!.options.handlers;
}

describe('the limit of agents on the machine', () => {
  it('without a limit every request starts at once', () => {
    const { bench, manager, projectId, otherProjectId } = fleetBench();
    ask(manager, projectId);
    ask(manager, otherProjectId);
    ask(manager, projectId, { kind: 'new' });
    expect(bench.fake.started).toHaveLength(3);
  });

  it('when it is reached a new request of any project waits, and no process starts for it', () => {
    const { bench, manager, projectId, otherProjectId } = fleetBench();
    manager.updateSettings({ maxAgentsAtOnce: 1 });
    ask(manager, projectId);
    const { requestId, sessionId } = ask(manager, otherProjectId);
    const state = manager.snapshot();
    expect(state.requests[requestId]?.state).toBe('queued');
    expect(state.sessions[sessionId]?.state).toBe('idle');
    expect(bench.fake.started).toHaveLength(1);
  });

  it('the request in line starts on its own when a turn ends', async () => {
    const { bench, manager, projectId, otherProjectId } = fleetBench();
    manager.updateSettings({ maxAgentsAtOnce: 1 });
    const first = ask(manager, projectId);
    const waiting = ask(manager, otherProjectId, { kind: 'main' }, 'Then this');
    handlersOf(bench, 0).onEvent(turnFinished(first.sessionId));
    await settled();
    expect(manager.snapshot().requests[waiting.requestId]?.state).toBe('running');
    expect(bench.fake.latest().sent.map((message) => message.text)).toEqual(['Then this']);
  });

  it('several in line start in the order they were made, one for each place', async () => {
    const { bench, manager, projectId, otherProjectId } = fleetBench();
    manager.updateSettings({ maxAgentsAtOnce: 1 });
    const first = ask(manager, projectId);
    ask(manager, otherProjectId, { kind: 'new' }, 'second');
    ask(manager, projectId, { kind: 'new' }, 'third');
    handlersOf(bench, 0).onEvent(turnFinished(first.sessionId));
    await settled();
    expect(bench.fake.started.map((session) => session.sent[0]?.text)).toEqual([
      'Finish this',
      'second',
    ]);
  });

  it('a message for a session that already works needs no place', () => {
    const { bench, manager, projectId } = fleetBench();
    manager.updateSettings({ maxAgentsAtOnce: 1 });
    ask(manager, projectId);
    const { requestId } = ask(manager, projectId, { kind: 'main' }, 'and also this');
    expect(manager.snapshot().requests[requestId]?.state).toBe('running');
    expect(bench.fake.latest().sent).toHaveLength(2);
  });

  it('two requests for the same session in line reach it in order', async () => {
    const { bench, manager, projectId, otherProjectId } = fleetBench();
    manager.updateSettings({ maxAgentsAtOnce: 1 });
    const first = ask(manager, projectId);
    ask(manager, otherProjectId, { kind: 'main' }, 'one');
    ask(manager, otherProjectId, { kind: 'main' }, 'two');
    expect(bench.fake.started).toHaveLength(1);
    handlersOf(bench, 0).onEvent(turnFinished(first.sessionId));
    await settled();
    expect(bench.fake.latest().sent.map((message) => message.text)).toEqual(['one', 'two']);
  });

  it('a running subagent holds a place too', async () => {
    const { bench, manager, projectId, otherProjectId } = fleetBench();
    manager.updateSettings({ maxAgentsAtOnce: 1 });
    const first = ask(manager, projectId);
    handlersOf(bench, 0).onEvent(agentSpawned(first.sessionId, 'a1'));
    const waiting = ask(manager, otherProjectId);
    handlersOf(bench, 0).onEvent(turnFinished(first.sessionId));
    handlersOf(bench, 0).onEvent({
      type: 'session.state_changed',
      payload: { sessionId: first.sessionId, state: 'idle' },
    });
    await settled();
    expect(manager.snapshot().requests[waiting.requestId]?.state).toBe('queued');
    handlersOf(bench, 0).onEvent({
      type: 'agent.finished',
      payload: { sessionId: first.sessionId, agentId: 'a1', status: 'completed', summary: '' },
    });
    await settled();
    expect(manager.snapshot().requests[waiting.requestId]?.state).toBe('running');
  });

  it('raising or removing the limit lets the line go', async () => {
    const { manager, projectId, otherProjectId } = fleetBench();
    manager.updateSettings({ maxAgentsAtOnce: 1 });
    ask(manager, projectId);
    const waiting = ask(manager, otherProjectId);
    manager.updateSettings({ maxAgentsAtOnce: null });
    await settled();
    expect(manager.snapshot().requests[waiting.requestId]?.state).toBe('running');
  });

  it('lowering it stops nobody', async () => {
    const { bench, manager, projectId, otherProjectId } = fleetBench();
    ask(manager, projectId);
    ask(manager, otherProjectId);
    manager.updateSettings({ maxAgentsAtOnce: 1 });
    await settled();
    expect(bench.fake.started.map((session) => [session.closed, session.interrupts])).toEqual([
      [false, 0],
      [false, 0],
    ]);
    expect(Object.values(manager.snapshot().sessions).map((session) => session.state)).toEqual([
      'working',
      'working',
    ]);
  });

  it('a request taken out of the line never starts, and the next one takes its turn', async () => {
    const { bench, manager, projectId, otherProjectId } = fleetBench();
    manager.updateSettings({ maxAgentsAtOnce: 1 });
    const first = ask(manager, projectId);
    const removed = ask(manager, otherProjectId, { kind: 'new' }, 'removed');
    ask(manager, otherProjectId, { kind: 'new' }, 'kept');
    manager.leaveLine(removed.requestId);
    handlersOf(bench, 0).onEvent(turnFinished(first.sessionId));
    await settled();
    expect(manager.snapshot().requests[removed.requestId]?.state).toBe('cancelled');
    expect(bench.fake.latest().sent[0]?.text).toBe('kept');
  });

  it('the line survives a restart, with the images of each request, and starts on its own', async () => {
    const { bench, manager, projectId, otherProjectId } = fleetBench();
    manager.updateSettings({ maxAgentsAtOnce: 1 });
    ask(manager, projectId);
    const image = bench.attachments.save({
      name: 'print.png',
      mediaType: 'image/png',
      dataBase64: TINY_PNG_BASE64,
    });
    const waiting = manager.createRequest({
      projectId: otherProjectId,
      text: 'After the restart',
      target: { kind: 'main' },
      priority: 'later',
      attachments: [image],
    });
    const restarted = bench.newManager();
    await settled();
    expect(restarted.snapshot().requests[waiting.requestId]?.state).toBe('running');
    expect(bench.fake.latest().sent).toMatchObject([
      {
        text: 'After the restart',
        priority: 'later',
        images: [{ mediaType: 'image/png', dataBase64: TINY_PNG_BASE64 }],
      },
    ]);
  });

  it('the turn that answers a request that waited completes it, also after a restart', async () => {
    const { bench, manager, projectId, otherProjectId } = fleetBench();
    manager.updateSettings({ maxAgentsAtOnce: 1 });
    ask(manager, projectId);
    const waiting = ask(manager, otherProjectId);
    const restarted = bench.newManager();
    await settled();
    const started = bench.fake.latest();
    started.options.handlers.onEvent(turnFinished(waiting.sessionId, [started.sent[0]!.messageId]));
    expect(restarted.snapshot().requests[waiting.requestId]?.state).toBe('done');
  });

  it('agents of a service that died hold no place after the restart', () => {
    const { bench, manager, projectId } = fleetBench();
    manager.updateSettings({ maxAgentsAtOnce: 1 });
    const { sessionId } = ask(manager, projectId);
    handlersOf(bench, 0).onEvent(agentSpawned(sessionId, 'a1'));
    const restarted = bench.newManager();
    expect(restarted.snapshot().sessions[sessionId]?.runningAgentIds).toEqual([]);
    const next = ask(restarted, projectId, { kind: 'new' });
    expect(restarted.snapshot().requests[next.requestId]?.state).toBe('running');
  });

  it('a project that leaves the panel takes its requests out of the line', async () => {
    const { bench, manager, projectId, otherProjectId } = fleetBench();
    manager.updateSettings({ maxAgentsAtOnce: 1 });
    const first = ask(manager, projectId);
    ask(manager, otherProjectId);
    manager.removeProject(otherProjectId);
    handlersOf(bench, 0).onEvent(turnFinished(first.sessionId));
    await settled();
    expect(bench.fake.started).toHaveLength(1);
  });
});
