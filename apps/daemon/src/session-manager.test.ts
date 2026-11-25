import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PermissionRequest } from '@crowd-control/agent-runtime';
import type { DomainEvent } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { NotFound, Refused, type SessionManager } from './session-manager.ts';
import { createTestBench, type TestBench, TINY_PNG_BASE64 } from './testing.ts';

function benchWithProject(): { bench: TestBench; manager: SessionManager; projectId: string } {
  const bench = createTestBench();
  const manager = bench.newManager();
  const projectId = manager.registerProject(bench.projectPath, 'Shop').id;
  return { bench, manager, projectId };
}

function ask(manager: SessionManager, projectId: string, text = 'Finish this') {
  return manager.createRequest({
    projectId,
    text,
    target: { kind: 'main' },
    priority: 'next',
    attachments: [],
  });
}

function permission(extra: Partial<PermissionRequest> = {}): PermissionRequest {
  return {
    requestId: 'runtime-1',
    origin: 'ask',
    toolName: 'Bash',
    toolUseId: 'tool-1',
    agentId: null,
    title: 'Run a command',
    description: '',
    reason: null,
    input: { command: 'gh pr ready 12' },
    questions: [],
    canRemember: true,
    startsOnDecline: false,
    ...extra,
  };
}

function turnFinished(
  sessionId: string,
  isError = false,
  answeredMessageIds: string[] = [],
): DomainEvent {
  return {
    type: 'turn.finished',
    payload: {
      sessionId,
      outcome: isError ? 'error_during_execution' : 'success',
      isError,
      result: '',
      costUsd: 0.1,
      durationMs: 10,
      turns: 1,
      inputTokens: 1,
      outputTokens: 1,
      answeredMessageIds,
    },
  };
}

describe('requests', () => {
  it('the first request to a project creates its agent and delivers text and image', () => {
    const { bench, manager, projectId } = benchWithProject();
    const image = bench.attachments.save({
      name: 'print.png',
      mediaType: 'image/png',
      dataBase64: TINY_PNG_BASE64,
    });
    const { sessionId, requestId } = manager.createRequest({
      projectId,
      text: 'Finish this:',
      target: { kind: 'main' },
      priority: 'now',
      attachments: [image],
    });
    const state = manager.snapshot();
    expect(state.projects[projectId]?.mainSessionId).toBe(sessionId);
    expect(state.sessions[sessionId]).toMatchObject({ main: true, state: 'working' });
    expect(state.requests[requestId]?.state).toBe('running');
    expect(bench.fake.latest().options.cwd).toBe(bench.projectPath);
    expect(bench.fake.latest().sent).toMatchObject([
      {
        text: 'Finish this:',
        images: [{ mediaType: 'image/png', dataBase64: TINY_PNG_BASE64 }],
        priority: 'now',
      },
    ]);
  });

  it('the image bytes are not written to the event log', () => {
    const { bench, manager, projectId } = benchWithProject();
    const image = bench.attachments.save({
      name: 'print.png',
      mediaType: 'image/png',
      dataBase64: TINY_PNG_BASE64,
    });
    manager.createRequest({
      projectId,
      text: '',
      target: { kind: 'main' },
      priority: 'next',
      attachments: [image],
    });
    expect(JSON.stringify(bench.store.readAfter(0))).not.toContain(TINY_PNG_BASE64);
  });

  it('a second request goes to the same project agent', () => {
    const { bench, manager, projectId } = benchWithProject();
    const first = ask(manager, projectId);
    const second = ask(manager, projectId, 'And this');
    expect(second.sessionId).toBe(first.sessionId);
    expect(bench.fake.started).toHaveLength(1);
    expect(bench.fake.latest().sent.map((message) => message.text)).toEqual([
      'Finish this',
      'And this',
    ]);
  });

  it('a request for a new session runs in parallel and is not the project agent', () => {
    const { bench, manager, projectId } = benchWithProject();
    const main = ask(manager, projectId);
    const side = manager.createRequest({
      projectId,
      text: 'Check the build',
      target: { kind: 'new' },
      priority: 'next',
      attachments: [],
    });
    const state = manager.snapshot();
    expect(side.sessionId).not.toBe(main.sessionId);
    expect(state.sessions[side.sessionId]).toMatchObject({ main: false, title: 'Check the build' });
    expect(state.projects[projectId]?.mainSessionId).toBe(main.sessionId);
    expect(bench.fake.started).toHaveLength(2);
  });

  it('a request without text and without attachment is refused', () => {
    const { manager, projectId } = benchWithProject();
    expect(() => ask(manager, projectId, '   ')).toThrow(Refused);
  });

  it('a request to an unknown project is not found', () => {
    const { manager } = benchWithProject();
    expect(() => ask(manager, 'missing')).toThrow(NotFound);
  });

  it('a session of another project cannot receive the request', () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId } = ask(manager, projectId);
    const other = manager.registerProject(`${bench.projectPath}/attachments`, 'Other').id;
    expect(() =>
      manager.createRequest({
        projectId: other,
        text: 'hi',
        target: { kind: 'session', sessionId },
        priority: 'next',
        attachments: [],
      }),
    ).toThrow(NotFound);
  });

  it('registering the same folder twice keeps one project', () => {
    const { bench, manager, projectId } = benchWithProject();
    expect(manager.registerProject(bench.projectPath, 'Again').id).toBe(projectId);
  });
});

describe('attention', () => {
  it('a permission request waits for the person and carries who asked', async () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId, requestId } = ask(manager, projectId);
    const answer = bench.fake.latest().options.handlers.onPermissionRequest(permission());
    const [item] = Object.values(manager.snapshot().attention);
    expect(item).toMatchObject({
      kind: 'permission',
      sessionId,
      projectId,
      toolName: 'Bash',
      asker: { agentId: null },
    });
    expect(manager.snapshot().sessions[sessionId]?.state).toBe('waiting');
    expect(manager.snapshot().requests[requestId]?.state).toBe('waiting');

    manager.resolveAttention(item?.id ?? '', { decision: 'allow', remember: true, answers: {} });
    await expect(answer).resolves.toEqual({ decision: 'allow', remember: true, answers: {} });
    expect(manager.snapshot().attention).toEqual({});
    expect(manager.snapshot().requests[requestId]?.state).toBe('running');
  });

  it('a question from the agent is raised as a question', () => {
    const { bench, manager, projectId } = benchWithProject();
    ask(manager, projectId);
    void bench.fake.latest().options.handlers.onPermissionRequest(
      permission({
        toolName: 'AskUserQuestion',
        questions: [
          { question: 'How many hours?', header: 'Hours', multiSelect: false, options: [] },
        ],
      }),
    );
    const [item] = Object.values(manager.snapshot().attention);
    expect(item).toMatchObject({ kind: 'question', questions: [{ question: 'How many hours?' }] });
  });

  it('a request the agent gave up on leaves the inbox and counts as declined', async () => {
    const { bench, manager, projectId } = benchWithProject();
    ask(manager, projectId);
    const { handlers } = bench.fake.latest().options;
    const answer = handlers.onPermissionRequest(permission({ requestId: 'runtime-9' }));
    handlers.onPermissionAborted('runtime-9');
    await expect(answer).resolves.toEqual({ decision: 'deny', message: '' });
    expect(manager.snapshot().attention).toEqual({});
  });

  it('answering an item that is no longer pending is not found', () => {
    const { manager } = benchWithProject();
    expect(() => {
      manager.resolveAttention('gone', { decision: 'deny', message: '' });
    }).toThrow(NotFound);
  });
});

describe('end of a turn', () => {
  it('a finished turn completes the request and frees the session', () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId, requestId } = ask(manager, projectId);
    bench.fake.latest().options.handlers.onEvent(turnFinished(sessionId));
    expect(manager.snapshot().requests[requestId]?.state).toBe('done');
    expect(manager.snapshot().sessions[sessionId]?.state).toBe('idle');
  });

  it('a turn completes only the requests it answered and leaves the queued one running', () => {
    const { bench, manager, projectId } = benchWithProject();
    const first = ask(manager, projectId, 'Do it');
    const later = ask(manager, projectId, 'Then this');
    const [firstMessage, laterMessage] = bench.fake
      .latest()
      .sent.map((message) => message.messageId);
    const { handlers } = bench.fake.latest().options;

    handlers.onEvent(turnFinished(first.sessionId, false, [firstMessage ?? '']));
    expect(manager.snapshot().requests[first.requestId]?.state).toBe('done');
    expect(manager.snapshot().requests[later.requestId]?.state).toBe('running');

    handlers.onEvent(turnFinished(first.sessionId, false, [laterMessage ?? '']));
    expect(manager.snapshot().requests[later.requestId]?.state).toBe('done');
  });

  it('a turn that ended in error fails the request', () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId, requestId } = ask(manager, projectId);
    bench.fake.latest().options.handlers.onEvent(turnFinished(sessionId, true));
    expect(manager.snapshot().requests[requestId]?.state).toBe('failed');
  });

  it('a session that reports its own state is not forced to idle', () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId } = ask(manager, projectId);
    const { handlers } = bench.fake.latest().options;
    handlers.onEvent({ type: 'session.state_changed', payload: { sessionId, state: 'working' } });
    handlers.onEvent(turnFinished(sessionId));
    expect(manager.snapshot().sessions[sessionId]?.state).toBe('working');
  });

  it('the same state reported twice is recorded once', () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId } = ask(manager, projectId);
    const { handlers } = bench.fake.latest().options;
    handlers.onEvent({ type: 'session.state_changed', payload: { sessionId, state: 'working' } });
    handlers.onEvent({ type: 'session.state_changed', payload: { sessionId, state: 'working' } });
    const changes = bench.store
      .readAfter(0)
      .filter((event) => event.type === 'session.state_changed');
    expect(changes).toHaveLength(1);
  });
});

describe('text being written', () => {
  it('a piece of the answer is passed on without being recorded', () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId } = ask(manager, projectId);
    const recorded = bench.store.lastEventId();
    bench.fake.latest().options.handlers.onLive({
      live: 'text',
      sessionId,
      agentToolUseId: null,
      kind: 'text',
      text: 'Checking',
    });
    expect(bench.liveSent).toMatchObject([{ sessionId, text: 'Checking' }]);
    expect(bench.store.lastEventId()).toBe(recorded);
  });
});

describe('interrupting', () => {
  it('a working session is interrupted', async () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId } = ask(manager, projectId);
    await manager.interrupt(sessionId);
    expect(bench.fake.latest().interrupts).toBe(1);
  });

  it('the turn that the person interrupted is recorded as interrupted, not as a failure', async () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId, requestId } = ask(manager, projectId);
    await manager.interrupt(sessionId);
    bench.fake.latest().options.handlers.onEvent(turnFinished(sessionId, true));
    const turn = bench.store.readAfter(0).find((event) => event.type === 'turn.finished');
    expect(turn?.payload).toMatchObject({ outcome: 'interrupted', isError: false, result: '' });
    expect(manager.snapshot().requests[requestId]?.state).toBe('cancelled');
  });

  it('a failure in a later turn is still a failure', async () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId } = ask(manager, projectId);
    const { handlers } = bench.fake.latest().options;
    await manager.interrupt(sessionId);
    handlers.onEvent(turnFinished(sessionId, true));
    const second = ask(manager, projectId, 'Again');
    handlers.onEvent(turnFinished(sessionId, true));
    expect(manager.snapshot().requests[second.requestId]?.state).toBe('failed');
  });

  it('interrupting a session that is not working does nothing', async () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId } = ask(manager, projectId);
    bench.fake.latest().options.handlers.onEvent(turnFinished(sessionId));
    await manager.interrupt(sessionId);
    expect(bench.fake.latest().interrupts).toBe(0);
  });

  it('interrupting an unknown session is not found', async () => {
    const { manager } = benchWithProject();
    await expect(manager.interrupt('missing')).rejects.toThrow(NotFound);
  });
});

describe('after the service restarts', () => {
  it('what was running is closed and the next request resumes the same conversation', () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId, requestId } = ask(manager, projectId);
    const { handlers } = bench.fake.latest().options;
    handlers.onEvent({
      type: 'session.initialized',
      payload: {
        sessionId,
        claudeSessionId: 'claude-42',
        claudeCodeVersion: '2.1.332',
        model: 'model-main',
        effort: 'high',
        permissionMode: 'acceptEdits',
        cwd: bench.projectPath,
        authentication: 'oauth',
        skills: [],
        slashCommands: [],
        agents: [],
        mcpServers: [],
      },
    });
    void handlers.onPermissionRequest(permission());

    const restarted = bench.newManager();
    const state = restarted.snapshot();
    expect(state.sessions[sessionId]?.state).toBe('stopped');
    expect(state.requests[requestId]?.state).toBe('cancelled');
    expect(state.attention).toEqual({});

    const again = ask(restarted, projectId, 'Continue');
    expect(again.sessionId).toBe(sessionId);
    expect(bench.fake.latest().options).toMatchObject({
      resumeClaudeSessionId: 'claude-42',
      permissionMode: 'acceptEdits',
    });
  });
});

describe('after the service is told to stop', () => {
  it('a working session is recorded as stopped before anything else happens', () => {
    const { manager, projectId } = benchWithProject();
    const { sessionId, requestId } = ask(manager, projectId);
    manager.shutdown();
    expect(manager.snapshot().sessions[sessionId]?.state).toBe('stopped');
    expect(manager.snapshot().requests[requestId]?.state).toBe('cancelled');
  });

  it('what the engine still reports is not recorded', () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId } = ask(manager, projectId);
    const { handlers } = bench.fake.latest().options;
    manager.shutdown();
    const recorded = bench.store.lastEventId();
    handlers.onEvent(turnFinished(sessionId));
    handlers.onPermissionAborted('runtime-1');
    handlers.onClosed();
    expect(bench.store.lastEventId()).toBe(recorded);
  });
});

describe('a session that closes on its own', () => {
  it('pending questions are closed and the session is marked stopped', async () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId, requestId } = ask(manager, projectId);
    const answer = bench.fake.latest().options.handlers.onPermissionRequest(permission());
    manager.shutdown();
    await expect(answer).resolves.toEqual({ decision: 'deny', message: '' });
    expect(manager.snapshot().sessions[sessionId]?.state).toBe('stopped');
    expect(manager.snapshot().requests[requestId]?.state).toBe('cancelled');
  });
});

describe('why the engine asked', () => {
  it('the reason of a permission request reaches the pending item', () => {
    const { bench, manager, projectId } = benchWithProject();
    ask(manager, projectId);
    void bench.fake
      .latest()
      .options.handlers.onPermissionRequest(permission({ reason: 'Not in the allowed list' }));
    expect(Object.values(manager.snapshot().attention)).toMatchObject([
      { toolName: 'Bash', reason: 'Not in the allowed list' },
    ]);
  });
});

describe('a result of the engine that is not the end of a turn', () => {
  it('a reopened session that reports an empty result first keeps its request running until the real turn ends', () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId, requestId } = ask(manager, projectId);
    const { handlers } = bench.fake.latest().options;
    handlers.onEvent({
      type: 'turn.finished',
      payload: {
        sessionId,
        outcome: 'success',
        isError: false,
        result: '',
        costUsd: 0,
        durationMs: 35,
        turns: 0,
        inputTokens: 0,
        outputTokens: 0,
        answeredMessageIds: [],
      },
    });
    expect(manager.snapshot().requests[requestId]?.state).toBe('running');
    expect(manager.snapshot().sessions[sessionId]?.state).toBe('working');
    const turnsSoFar = bench.store.readAfter(0).filter((event) => event.type === 'turn.finished');
    expect(turnsSoFar).toEqual([]);

    handlers.onEvent(turnFinished(sessionId));
    expect(manager.snapshot().requests[requestId]?.state).toBe('done');
  });

  it('an empty result that is an error still ends the turn', () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId, requestId } = ask(manager, projectId);
    bench.fake.latest().options.handlers.onEvent({
      type: 'turn.finished',
      payload: {
        sessionId,
        outcome: 'error_during_execution',
        isError: true,
        result: '',
        costUsd: 0,
        durationMs: 5,
        turns: 0,
        inputTokens: 0,
        outputTokens: 0,
        answeredMessageIds: [],
      },
    });
    expect(manager.snapshot().requests[requestId]?.state).toBe('failed');
  });
});

describe('a turn that ends with agents still working in the background', () => {
  function spawn(sessionId: string, agentId: string): DomainEvent {
    return {
      type: 'agent.spawned',
      payload: {
        sessionId,
        agentId,
        toolUseId: `tool-${agentId}`,
        parentAgentId: null,
        name: agentId,
        description: 'Review the change',
        agentType: 'code-review',
        taskType: 'local_agent',
        requestedModel: null,
        requestedEffort: null,
        background: true,
      },
    };
  }

  function finish(sessionId: string, agentId: string): DomainEvent {
    return {
      type: 'agent.finished',
      payload: { sessionId, agentId, status: 'completed', summary: 'approved' },
    };
  }

  function longTurn(sessionId: string, answeredMessageIds: string[] = []): DomainEvent {
    const base = turnFinished(sessionId, false, answeredMessageIds);
    return base.type === 'turn.finished'
      ? { ...base, payload: { ...base.payload, durationMs: 60_000 } }
      : base;
  }

  it('keeps the request running and calls nobody: the work is not over', () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId, requestId } = ask(manager, projectId);
    const started = bench.fake.latest();
    started.options.handlers.onEvent(spawn(sessionId, 'r1'));
    started.options.handlers.onEvent(longTurn(sessionId, [started.sent[0]?.messageId ?? '']));
    expect(manager.snapshot().requests[requestId]?.state).toBe('running');
    expect(manager.snapshot().sessions[sessionId]?.state).toBe('working');
    expect(bench.alerts).toEqual([]);
  });

  it('closes the request and calls the person when the turn that follows the agents ends', () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId, requestId } = ask(manager, projectId);
    const started = bench.fake.latest();
    started.options.handlers.onEvent(spawn(sessionId, 'r1'));
    started.options.handlers.onEvent(longTurn(sessionId, [started.sent[0]?.messageId ?? '']));
    started.options.handlers.onEvent(finish(sessionId, 'r1'));
    started.options.handlers.onEvent(longTurn(sessionId));
    expect(manager.snapshot().requests[requestId]?.state).toBe('done');
    expect(bench.alerts.map((alert) => alert.body)).toEqual([
      'Shop: o agente terminou e espera você.',
    ]);
  });

  it('a turn that fails is a failure even with agents still working', () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId, requestId } = ask(manager, projectId);
    const started = bench.fake.latest();
    started.options.handlers.onEvent(spawn(sessionId, 'r1'));
    started.options.handlers.onEvent(turnFinished(sessionId, true));
    expect(manager.snapshot().requests[requestId]?.state).toBe('failed');
    expect(bench.alerts).toHaveLength(1);
  });
});

describe('what is still being written live', () => {
  it('goes out before the event that ends it, so no piece arrives after the final message', () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId } = ask(manager, projectId);
    const { handlers } = bench.fake.latest().options;
    const order: string[] = [];
    bench.live.subscribe(() => order.push('live'));
    bench.store.subscribe((event) => {
      if (event.type === 'message.assistant') order.push('final');
    });
    bench.holdLive();
    handlers.onLive({
      live: 'text',
      sessionId,
      agentToolUseId: null,
      kind: 'text',
      text: 'Checking',
    });
    handlers.onEvent({
      type: 'message.assistant',
      payload: { sessionId, messageId: 'm1', agentToolUseId: null, kind: 'text', text: 'Checking' },
    });
    expect(order).toEqual(['live', 'final']);
  });
});

describe('how long things took in a project', () => {
  function agentRun(sessionId: string, agentId: string): DomainEvent[] {
    return [
      {
        type: 'agent.spawned',
        payload: {
          sessionId,
          agentId,
          toolUseId: `tool-${agentId}`,
          parentAgentId: null,
          name: null,
          description: 'Review the change',
          agentType: 'code-review',
          taskType: 'local_agent',
          requestedModel: null,
          requestedEffort: null,
          background: true,
        },
      },
      {
        type: 'agent.finished',
        payload: { sessionId, agentId, status: 'completed', summary: 'approved' },
      },
    ];
  }

  it('is measured from the sessions of that project only, and told to the next session it opens', () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId } = ask(manager, projectId);
    const [spawned, finished] = agentRun(sessionId, 'r1');
    const { handlers } = bench.fake.latest().options;
    if (spawned) handlers.onEvent(spawned);
    bench.clock.advance(12 * 60_000);
    if (finished) handlers.onEvent(finished);

    const measured = manager.timingsOf(projectId)['agent:code-review'];
    expect(measured?.runs).toBe(1);
    expect(Math.round((measured?.typicalMs ?? 0) / 60_000)).toBe(12);
    const other = manager.registerProject(mkdtempSync(join(tmpdir(), 'stock-')), 'Stock');
    expect(manager.timingsOf(other.id)).toEqual({});

    manager.createRequest({
      projectId,
      text: 'Another request',
      target: { kind: 'new' },
      priority: 'next',
      attachments: [],
    });
    expect(bench.fake.latest().options.instructions).toContain(
      '- agent code-review: 12 min (1 run)',
    );
  });

  it('a project with nothing measured gets no section about times', () => {
    const { bench, manager, projectId } = benchWithProject();
    ask(manager, projectId);
    expect(bench.fake.latest().options.instructions).not.toContain('how long things take');
  });
});
