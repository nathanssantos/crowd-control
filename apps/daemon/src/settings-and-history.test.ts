import type { ConversationInfo, PermissionRequest } from '@crowd-control/agent-runtime';
import { type DomainEvent, sessionStream } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { NotFound, type SessionManager } from './session-manager.ts';
import { createTestBench, type TestBench } from './testing.ts';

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
    title: '',
    description: '',
    reason: null,
    input: { command: 'gh pr ready 12' },
    questions: [],
    canRemember: true,
    startsOnDecline: false,
    ...extra,
  };
}

function turnFinished(sessionId: string, durationMs: number, isError = false): DomainEvent {
  return {
    type: 'turn.finished',
    payload: {
      sessionId,
      outcome: isError ? 'error_during_execution' : 'success',
      isError,
      result: '',
      costUsd: 0,
      durationMs,
      turns: 1,
      inputTokens: 1,
      outputTokens: 1,
    },
  };
}

function conversation(extra: Partial<ConversationInfo> = {}): ConversationInfo {
  return {
    claudeSessionId: 'claude-old',
    title: 'Release checks in parallel',
    firstPrompt: 'Make the release checks run in parallel',
    lastModifiedAt: '2026-11-20T10:00:00.000Z',
    createdAt: null,
    gitBranch: 'ci/parallel',
    sizeBytes: 1000,
    ...extra,
  };
}

describe('the guided mode', () => {
  it('is a setting of the panel, kept with the others', () => {
    const { manager } = benchWithProject();
    manager.updateSettings({ interfaceMode: 'guided' });
    expect(manager.snapshot().settings).toMatchObject({
      interfaceMode: 'guided',
      defaultPermissionMode: 'default',
    });
  });
});

describe('default permission mode', () => {
  it('a new session starts in the mode the person chose as default', () => {
    const { bench, manager, projectId } = benchWithProject();
    manager.updateSettings({ defaultPermissionMode: 'auto' });
    ask(manager, projectId);
    expect(bench.fake.latest().options.permissionMode).toBe('auto');
  });

  it('changing the default also switches the sessions that already exist', async () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId } = ask(manager, projectId);
    manager.updateSettings({ defaultPermissionMode: 'auto' });
    await Promise.resolve();
    expect(bench.fake.latest().modes).toEqual(['auto']);
    expect(manager.snapshot().sessions[sessionId]?.permissionMode).toBe('auto');
  });

  it('the mode recorded is the one the engine says is in effect, with a notice when it is another', async () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId } = ask(manager, projectId);
    bench.fake.latest().modeInEffect = 'default';
    await manager.setPermissionMode(sessionId, 'auto');
    expect(manager.snapshot().sessions[sessionId]?.permissionMode).toBe('default');
    const notices = bench.store
      .readStream(sessionStream(sessionId), 0)
      .flatMap((event) => (event.type === 'session.notice' ? [event.payload] : []));
    expect(notices).toMatchObject([{ code: 'mode_not_applied', level: 'warning', text: 'auto' }]);
  });

  it('a mode the engine applied as asked raises no notice', async () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId } = ask(manager, projectId);
    await manager.setPermissionMode(sessionId, 'acceptEdits');
    expect(manager.snapshot().sessions[sessionId]?.permissionMode).toBe('acceptEdits');
    const kinds = bench.store.readStream(sessionStream(sessionId), 0).map((event) => event.type);
    expect(kinds).not.toContain('session.notice');
  });

  it('changing only the alerts leaves the mode of the sessions alone', async () => {
    const { bench, manager, projectId } = benchWithProject();
    ask(manager, projectId);
    const settings = manager.updateSettings({ alertsEnabled: false });
    await Promise.resolve();
    expect(settings).toMatchObject({ defaultPermissionMode: 'default', alertsEnabled: false });
    expect(bench.fake.latest().modes).toEqual([]);
  });

  it('the settings survive a restart of the service', () => {
    const { bench, manager } = benchWithProject();
    manager.updateSettings({ defaultPermissionMode: 'auto', alertsEnabled: false });
    expect(bench.newManager().snapshot().settings).toMatchObject({
      defaultPermissionMode: 'auto',
      alertsEnabled: false,
    });
  });
});

describe('engine profiles', () => {
  it('a first request is a complex task: opus at high', () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId } = ask(manager, projectId);
    expect(bench.fake.latest().options).toMatchObject({ model: 'opus', effort: 'high' });
    expect(manager.snapshot().sessions[sessionId]).toMatchObject({
      profile: 'complex',
      chosenModel: 'opus',
      chosenEffort: 'high',
    });
  });

  it('the project agent is told the two levels so it can choose one for each subagent', () => {
    const { bench, manager, projectId } = benchWithProject();
    manager.updateSettings({
      profiles: {
        complex: { model: 'opus', effort: 'max' },
        simple: { model: 'haiku', effort: 'low' },
      },
    });
    ask(manager, projectId);
    const { instructions } = bench.fake.latest().options;
    expect(instructions).toContain('model "opus", effort "max"');
    expect(instructions).toContain('model "haiku", effort "low"');
  });

  it('a request marked as simple starts its session on opus at medium', () => {
    const { bench, manager, projectId } = benchWithProject();
    manager.createRequest({
      projectId,
      text: 'Log two hours',
      target: { kind: 'new' },
      priority: 'next',
      profile: 'simple',
      attachments: [],
    });
    expect(bench.fake.latest().options).toMatchObject({ model: 'opus', effort: 'medium' });
  });

  it('a request that names an effort starts its session on that effort, with the model it would have', () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId } = manager.createRequest({
      projectId,
      text: 'Think hard about this',
      target: { kind: 'new' },
      priority: 'next',
      effort: 'max',
      attachments: [],
    });
    expect(bench.fake.latest().options).toMatchObject({ model: 'opus', effort: 'max' });
    expect(manager.snapshot().sessions[sessionId]).toMatchObject({
      profile: 'custom',
      chosenEffort: 'max',
    });
  });

  it('an effort that is the one of a task profile keeps the session on that profile', () => {
    const { manager, projectId } = benchWithProject();
    const { sessionId } = manager.createRequest({
      projectId,
      text: 'Log two hours',
      target: { kind: 'new' },
      priority: 'next',
      effort: 'medium',
      attachments: [],
    });
    expect(manager.snapshot().sessions[sessionId]).toMatchObject({
      profile: 'simple',
      chosenEffort: 'medium',
    });
  });

  it('a request that names a model starts its session on that model, with the effort it would have', () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId } = manager.createRequest({
      projectId,
      text: 'A quick look',
      target: { kind: 'new' },
      priority: 'next',
      model: 'haiku',
      attachments: [],
    });
    expect(bench.fake.latest().options).toMatchObject({ model: 'haiku', effort: 'high' });
    expect(manager.snapshot().sessions[sessionId]).toMatchObject({
      profile: 'custom',
      chosenModel: 'haiku',
    });
  });

  it('a request that names both changes both, and going back to the pair of a profile is that profile again', () => {
    const { manager, projectId } = benchWithProject();
    const { sessionId } = manager.createRequest({
      projectId,
      text: 'First',
      target: { kind: 'new' },
      priority: 'next',
      model: 'sonnet',
      effort: 'low',
      attachments: [],
    });
    expect(manager.snapshot().sessions[sessionId]).toMatchObject({
      profile: 'custom',
      chosenModel: 'sonnet',
      chosenEffort: 'low',
    });
    manager.createRequest({
      projectId,
      text: 'Second',
      target: { kind: 'session', sessionId },
      priority: 'next',
      model: 'opus',
      effort: 'high',
      attachments: [],
    });
    expect(manager.snapshot().sessions[sessionId]).toMatchObject({
      profile: 'complex',
      chosenModel: 'opus',
      chosenEffort: 'high',
    });
  });

  it('a request without an effort leaves the session as it was', () => {
    const { manager, projectId } = benchWithProject();
    const { sessionId } = manager.createRequest({
      projectId,
      text: 'First',
      target: { kind: 'new' },
      priority: 'next',
      effort: 'low',
      attachments: [],
    });
    manager.createRequest({
      projectId,
      text: 'Second',
      target: { kind: 'session', sessionId },
      priority: 'next',
      attachments: [],
    });
    expect(manager.snapshot().sessions[sessionId]).toMatchObject({
      profile: 'custom',
      chosenEffort: 'low',
    });
  });

  it('a simple request to a session running as complex switches the engine before it is delivered', async () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId } = ask(manager, projectId);
    manager.createRequest({
      projectId,
      text: 'Now something small',
      target: { kind: 'session', sessionId },
      priority: 'next',
      profile: 'simple',
      attachments: [],
    });
    expect(bench.fake.latest().sent).toHaveLength(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(bench.fake.latest().engines).toEqual([{ model: 'opus', effort: 'medium' }]);
    expect(bench.fake.latest().sent.map((message) => message.text)).toEqual([
      'Finish this',
      'Now something small',
    ]);
    expect(manager.snapshot().sessions[sessionId]?.profile).toBe('simple');
  });

  it('a request without a profile keeps the engine the session already has', () => {
    const { bench, manager, projectId } = benchWithProject();
    ask(manager, projectId);
    ask(manager, projectId, 'More of the same');
    expect(bench.fake.latest().engines).toEqual([]);
    expect(bench.fake.latest().sent).toHaveLength(2);
  });

  it('the person can set a model and an effort of their own on a session', async () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId } = ask(manager, projectId);
    await manager.setEngine(sessionId, { model: 'haiku', effort: null });
    expect(bench.fake.latest().engines).toEqual([{ model: 'haiku', effort: null }]);
    expect(manager.snapshot().sessions[sessionId]).toMatchObject({
      profile: 'custom',
      chosenModel: 'haiku',
      chosenEffort: null,
    });
  });

  it('a session can go back to a profile by its name', async () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId } = ask(manager, projectId);
    await manager.setEngine(sessionId, { profile: 'simple' });
    expect(bench.fake.latest().engines).toEqual([{ model: 'opus', effort: 'medium' }]);
  });

  it('changing what a profile means reaches the sessions that run on it', async () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId } = ask(manager, projectId);
    manager.updateSettings({
      profiles: {
        complex: { model: 'fable', effort: 'max' },
        simple: { model: 'opus', effort: 'medium' },
      },
    });
    await Promise.resolve();
    expect(bench.fake.latest().engines).toEqual([{ model: 'fable', effort: 'max' }]);
    expect(manager.snapshot().sessions[sessionId]).toMatchObject({
      chosenModel: 'fable',
      chosenEffort: 'max',
    });
  });

  it('a session with an engine of its own is not touched when the profiles change', async () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId } = ask(manager, projectId);
    await manager.setEngine(sessionId, { model: 'haiku', effort: 'low' });
    manager.updateSettings({
      profiles: {
        complex: { model: 'fable', effort: 'max' },
        simple: { model: 'opus', effort: 'medium' },
      },
    });
    await Promise.resolve();
    expect(bench.fake.latest().engines).toEqual([{ model: 'haiku', effort: 'low' }]);
  });

  it('after a restart the session comes back on the engine it had', () => {
    const { bench, manager, projectId } = benchWithProject();
    manager.createRequest({
      projectId,
      text: 'Small thing',
      target: { kind: 'main' },
      priority: 'next',
      profile: 'simple',
      attachments: [],
    });
    const restarted = bench.newManager();
    ask(restarted, projectId, 'Continue');
    expect(bench.fake.latest().options).toMatchObject({ model: 'opus', effort: 'medium' });
  });

  it('setting the engine of an unknown session is not found', async () => {
    const { manager } = benchWithProject();
    await expect(manager.setEngine('missing', { profile: 'simple' })).rejects.toThrow(NotFound);
  });
});

describe('alerts that call the person', () => {
  it('a permission request alerts with the project name', () => {
    const { bench, manager, projectId } = benchWithProject();
    ask(manager, projectId);
    void bench.fake.latest().options.handlers.onPermissionRequest(permission());
    expect(bench.alerts).toEqual([
      { title: 'Crowd Control', body: 'Shop: o agente pede uma permissão.' },
    ]);
  });

  it('a question and an action blocked by the automatic mode say so', () => {
    const { bench, manager, projectId } = benchWithProject();
    ask(manager, projectId);
    const { handlers } = bench.fake.latest().options;
    void handlers.onPermissionRequest(permission({ toolName: 'AskUserQuestion' }));
    void handlers.onPermissionRequest(permission({ requestId: 'r2', origin: 'auto_denied' }));
    expect(bench.alerts.map((alert) => alert.body)).toEqual([
      'Shop: o agente fez uma pergunta.',
      'Shop: o modo automático barrou uma ação e o agente pede autorização.',
    ]);
  });

  it('an action blocked by the automatic mode is raised with its origin', () => {
    const { bench, manager, projectId } = benchWithProject();
    ask(manager, projectId);
    void bench.fake
      .latest()
      .options.handlers.onPermissionRequest(
        permission({ origin: 'auto_denied', startsOnDecline: true }),
      );
    const [item] = Object.values(manager.snapshot().attention);
    expect(item).toMatchObject({
      kind: 'permission',
      origin: 'auto_denied',
      startsOnDecline: true,
    });
  });

  it('a long turn that ends alerts, a quick answer does not', () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId } = ask(manager, projectId);
    const { handlers } = bench.fake.latest().options;
    handlers.onEvent(turnFinished(sessionId, 2_000));
    expect(bench.alerts).toEqual([]);
    ask(manager, projectId, 'Again');
    handlers.onEvent(turnFinished(sessionId, 60_000));
    expect(bench.alerts.map((alert) => alert.body)).toEqual([
      'Shop: o agente terminou e espera você.',
    ]);
  });

  it('a turn that fails alerts however short it was', () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId } = ask(manager, projectId);
    bench.fake.latest().options.handlers.onEvent(turnFinished(sessionId, 200, true));
    expect(bench.alerts.map((alert) => alert.body)).toEqual(['Shop: o agente parou com erro.']);
  });

  it('a turn the person interrupted does not alert', async () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId } = ask(manager, projectId);
    await manager.interrupt(sessionId);
    bench.fake.latest().options.handlers.onEvent(turnFinished(sessionId, 60_000, true));
    expect(bench.alerts).toEqual([]);
  });

  it('a session that fails alerts', () => {
    const { bench, manager, projectId } = benchWithProject();
    const { sessionId } = ask(manager, projectId);
    bench.fake.latest().options.handlers.onEvent({
      type: 'session.failed',
      payload: { sessionId, message: 'gone' },
    });
    expect(bench.alerts.map((alert) => alert.body)).toEqual(['Shop: o agente parou com erro.']);
  });

  it('nothing alerts while the person has the alerts turned off', () => {
    const { bench, manager, projectId } = benchWithProject();
    manager.updateSettings({ alertsEnabled: false });
    ask(manager, projectId);
    void bench.fake.latest().options.handlers.onPermissionRequest(permission());
    expect(bench.alerts).toEqual([]);
  });

  it('the test alert fires even with nothing pending', () => {
    const { bench, manager } = benchWithProject();
    manager.testAlert();
    expect(bench.alerts).toHaveLength(1);
  });
});

describe('conversation history', () => {
  it('lists the conversations of the project folder, newest information included', async () => {
    const { bench, manager, projectId } = benchWithProject();
    bench.fake.conversations.push(conversation());
    expect(await manager.listConversations(projectId)).toEqual([
      { ...conversation(), recentlyActive: false, adoptedSessionId: null },
    ]);
  });

  it('a conversation changed moments ago is flagged as possibly open elsewhere', async () => {
    const { bench, manager, projectId } = benchWithProject();
    bench.fake.conversations.push(conversation({ lastModifiedAt: '2026-11-25T12:00:00.000Z' }));
    const [listed] = await manager.listConversations(projectId);
    expect(listed?.recentlyActive).toBe(true);
  });

  it('continuing a conversation creates the project agent on top of it, with its history', async () => {
    const { bench, manager, projectId } = benchWithProject();
    bench.fake.conversations.push(conversation());
    bench.fake.history.push({
      type: 'message.user',
      payload: {
        sessionId: 'placeholder',
        messageId: 'old-1',
        requestId: null,
        text: 'Old ask',
        attachments: [],
      },
    });
    const sessionId = await manager.adoptConversation(projectId, 'claude-old', 'continue', true);
    const state = manager.snapshot();
    expect(state.sessions[sessionId]).toMatchObject({
      title: 'Release checks in parallel',
      main: true,
      claudeSessionId: 'claude-old',
      forkOnResume: false,
    });
    expect(state.projects[projectId]?.mainSessionId).toBe(sessionId);
    expect(bench.store.readAfter(0).some((event) => event.type === 'message.user')).toBe(true);

    ask(manager, projectId, 'Finish this');
    expect(bench.fake.latest().options).toMatchObject({
      resumeClaudeSessionId: 'claude-old',
      forkConversation: false,
    });
  });

  it('continuing the same conversation twice opens the same session', async () => {
    const { bench, manager, projectId } = benchWithProject();
    bench.fake.conversations.push(conversation());
    const first = await manager.adoptConversation(projectId, 'claude-old', 'continue', true);
    const second = await manager.adoptConversation(projectId, 'claude-old', 'continue', false);
    expect(second).toBe(first);
    const [listed] = await manager.listConversations(projectId);
    expect(listed?.adoptedSessionId).toBe(first);
  });

  it('a fork is a separate session that starts by forking and leaves the original alone', async () => {
    const { bench, manager, projectId } = benchWithProject();
    bench.fake.conversations.push(conversation());
    const sessionId = await manager.adoptConversation(projectId, 'claude-old', 'fork', false);
    expect(manager.snapshot().sessions[sessionId]).toMatchObject({
      main: false,
      forkOnResume: true,
    });
    manager.createRequest({
      projectId,
      text: 'Try another way',
      target: { kind: 'session', sessionId },
      priority: 'next',
      attachments: [],
    });
    expect(bench.fake.latest().options).toMatchObject({
      resumeClaudeSessionId: 'claude-old',
      forkConversation: true,
    });
  });

  it('a conversation that is not in the project folder is not found', async () => {
    const { manager, projectId } = benchWithProject();
    await expect(manager.adoptConversation(projectId, 'missing', 'continue', true)).rejects.toThrow(
      NotFound,
    );
  });
});
