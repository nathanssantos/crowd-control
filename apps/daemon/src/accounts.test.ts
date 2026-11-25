import { existsSync } from 'node:fs';
import { type DomainEvent, sessionStream, USAGE_LIMIT_OUTCOME } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { Refused, type SessionManager } from './session-manager.ts';
import { createTestBench, MACHINE_LOGIN, type TestBench } from './testing.ts';

const HOUR_MS = 1000 * 60 * 60; // 1 h
const IN_ONE_HOUR = '2026-11-25T13:00:00.000Z';

interface Setup {
  bench: TestBench;
  manager: SessionManager;
  projectId: string;
  personalId: string;
  personalFolder: string;
}

function setup(): Setup {
  const bench = createTestBench();
  const manager = bench.newManager();
  const projectId = manager.registerProject(bench.projectPath, 'Shop').id;
  const { account } = manager.addAccount('Personal');
  return {
    bench,
    manager,
    projectId,
    personalId: account.id,
    personalFolder: account.configDirectory ?? '',
  };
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

function initialized(sessionId: string): DomainEvent {
  return {
    type: 'session.initialized',
    payload: {
      sessionId,
      claudeSessionId: 'claude-42',
      claudeCodeVersion: '2.1.332',
      model: 'model-main',
      effort: 'high',
      permissionMode: 'default',
      cwd: '/repos/shop',
      authentication: 'oauth',
      skills: [],
      slashCommands: [],
      agents: [],
      mcpServers: [],
    },
  };
}

function reading(
  sessionId: string,
  status: string,
  limitType = 'five_hour',
  utilization: number | null = null,
): DomainEvent {
  return {
    type: 'usage.rate_limited',
    payload: { sessionId, status, resetsAt: IN_ONE_HOUR, limitType, utilization },
  };
}

function turnFinished(sessionId: string, isError = false): DomainEvent {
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
    },
  };
}

function eventsOf(bench: TestBench, sessionId: string) {
  return bench.store.readStream(sessionStream(sessionId), 0);
}

function accountChanges(bench: TestBench, sessionId: string) {
  return eventsOf(bench, sessionId).flatMap((event) =>
    event.type === 'session.account_changed' ? [event.payload] : [],
  );
}

describe('the accounts the panel knows', () => {
  it('a new account gets its own folder and the command that signs in to it', () => {
    const bench = createTestBench();
    const manager = bench.newManager();
    const { account, loginCommand } = manager.addAccount('Personal');
    expect(account).toMatchObject({ label: 'Personal', enabled: true, identity: null });
    expect(existsSync(account.configDirectory ?? '')).toBe(true);
    expect(loginCommand).toBe(`CLAUDE_CONFIG_DIR='${account.configDirectory ?? ''}' claude`);
    expect(manager.snapshot().accountOrder).toEqual(['default', account.id]);
  });

  it('checking an account records who is signed in, with the e-mail masked', async () => {
    const { bench, manager, personalId, personalFolder } = setup();
    bench.fake.signedIn.set(personalFolder, {
      organization: null,
      plan: 'max',
      email: 'person@home.test',
      authentication: null,
    });
    const { account } = await manager.checkAccount(personalId);
    expect(account.identity).toMatchObject({ plan: 'max', email: 'p•••@home.test' });
    expect(JSON.stringify(bench.store.readAfter(0))).not.toContain('person@home.test');
  });

  it('an account nobody signed in to yet has no identity, and the command comes again', async () => {
    const { manager, personalId } = setup();
    const { account, loginCommand } = await manager.checkAccount(personalId);
    expect(account.identity).toBeNull();
    expect(loginCommand).toContain('CLAUDE_CONFIG_DIR=');
  });

  it('the account of the machine can be checked, and it has no command to show', async () => {
    const { bench, manager } = setup();
    bench.fake.signedIn.set(MACHINE_LOGIN, {
      organization: 'Shop',
      plan: 'team',
      email: 'me@shop.test',
      authentication: null,
    });
    const { account, loginCommand } = await manager.checkAccount('default');
    expect(account.identity).toMatchObject({ organization: 'Shop', plan: 'team' });
    expect(loginCommand).toBeNull();
  });

  it('the account of the machine is never removed, and one account always stays enabled', () => {
    const { manager, personalId } = setup();
    expect(() => {
      manager.removeAccount('default');
    }).toThrow(Refused);
    manager.updateAccount(personalId, { enabled: false });
    expect(() => manager.updateAccount('default', { enabled: false })).toThrow(Refused);
  });

  it('removing an account deletes its folder and takes it out of the order', () => {
    const { manager, personalId, personalFolder } = setup();
    manager.removeAccount(personalId);
    expect(existsSync(personalFolder)).toBe(false);
    expect(manager.snapshot().accountOrder).toEqual(['default']);
  });

  it('an account with a session working on it is not removed', () => {
    const { manager, projectId, personalId } = setup();
    manager.orderAccounts([personalId, 'default']);
    ask(manager, projectId);
    expect(() => {
      manager.removeAccount(personalId);
    }).toThrow(Refused);
  });
});

describe('which account a session runs on', () => {
  it('a session starts on the first account of the order: out of the box, the login of the machine', () => {
    const { bench, manager, projectId } = setup();
    const { sessionId } = ask(manager, projectId);
    expect(bench.fake.latest().options.configDirectory).toBeNull();
    expect(manager.snapshot().sessions[sessionId]?.accountId).toBe('default');
  });

  it('the order the person set decides the first account', () => {
    const { bench, manager, projectId, personalId, personalFolder } = setup();
    manager.orderAccounts([personalId, 'default']);
    ask(manager, projectId);
    expect(bench.fake.latest().options.configDirectory).toBe(personalFolder);
  });

  it('an account kept away from a project does not run it', () => {
    const { bench, manager, projectId, personalId } = setup();
    manager.orderAccounts([personalId, 'default']);
    manager.updateAccount(personalId, { allowedProjectIds: ['another-project'] });
    ask(manager, projectId);
    expect(bench.fake.latest().options.configDirectory).toBeNull();
  });

  it('a limit reading counts for the account the session was running on', () => {
    const { bench, manager, projectId } = setup();
    const { sessionId } = ask(manager, projectId);
    bench.fake.latest().options.handlers.onEvent(reading(sessionId, 'allowed', 'seven_day', 0.4));
    expect(manager.snapshot().limits.default?.seven_day).toMatchObject({ utilization: 0.4 });
  });
});

describe('moving to the next account by itself', () => {
  it('a limit reached in the middle of a turn: the session continues on the next account, same conversation', () => {
    const { bench, manager, projectId, personalId, personalFolder } = setup();
    const { sessionId, requestId } = ask(manager, projectId);
    const first = bench.fake.latest();
    first.options.handlers.onEvent(initialized(sessionId));
    first.options.handlers.onEvent(reading(sessionId, 'rejected'));
    first.options.handlers.onEvent(turnFinished(sessionId, true));

    const second = bench.fake.latest();
    expect(first.closed).toBe(true);
    expect(second).not.toBe(first);
    expect(second.options).toMatchObject({
      configDirectory: personalFolder,
      resumeClaudeSessionId: 'claude-42',
    });
    expect(second.sent).toHaveLength(1);
    expect(second.sent[0]?.text).toContain('reached its usage limit');

    const state = manager.snapshot();
    expect(state.sessions[sessionId]).toMatchObject({ accountId: personalId, state: 'working' });
    expect(state.requests[requestId]?.state).toBe('running');
    expect(accountChanges(bench, sessionId).at(-1)).toMatchObject({
      accountId: personalId,
      previousAccountId: 'default',
      reason: 'limit_reached',
      limitType: 'five_hour',
      resetsAt: IN_ONE_HOUR,
    });
    const turns = eventsOf(bench, sessionId).flatMap((event) =>
      event.type === 'turn.finished' ? [event.payload] : [],
    );
    expect(turns).toMatchObject([{ outcome: USAGE_LIMIT_OUTCOME, isError: false }]);

    second.options.handlers.onEvent(turnFinished(sessionId));
    expect(manager.snapshot().requests[requestId]?.state).toBe('done');
  });

  it('what the engine left behind still sends is ignored once the session moved', () => {
    const { bench, manager, projectId } = setup();
    const { sessionId } = ask(manager, projectId);
    const first = bench.fake.latest();
    first.options.handlers.onEvent(reading(sessionId, 'rejected'));
    first.options.handlers.onEvent(turnFinished(sessionId, true));
    first.options.handlers.onEvent({
      type: 'session.state_changed',
      payload: { sessionId, state: 'idle' },
    });
    first.options.handlers.onClosed();
    expect(manager.snapshot().sessions[sessionId]?.state).toBe('working');
    expect(bench.fake.latest().closed).toBe(false);
  });

  it('near the session limit: the turn ends as usual and the next request goes to the next account', () => {
    const { bench, manager, projectId, personalId, personalFolder } = setup();
    const { sessionId, requestId } = ask(manager, projectId);
    const first = bench.fake.latest();
    first.options.handlers.onEvent(initialized(sessionId));
    first.options.handlers.onEvent(reading(sessionId, 'allowed', 'five_hour', 0.93));
    first.options.handlers.onEvent(turnFinished(sessionId));

    expect(manager.snapshot().requests[requestId]?.state).toBe('done');
    expect(manager.snapshot().sessions[sessionId]).toMatchObject({
      accountId: 'default',
      state: 'idle',
    });
    expect(first.closed).toBe(true);
    expect(bench.fake.started).toHaveLength(1);

    ask(manager, projectId, 'And now this');
    const second = bench.fake.latest();
    expect(second.options).toMatchObject({
      configDirectory: personalFolder,
      resumeClaudeSessionId: 'claude-42',
    });
    expect(second.sent.map((message) => message.text)).toEqual(['And now this']);
    expect(accountChanges(bench, sessionId).at(-1)).toMatchObject({
      accountId: personalId,
      reason: 'near_limit',
    });
  });

  it('the weekly limit only moves the session once it is reached', () => {
    const { bench, manager, projectId } = setup();
    const { sessionId } = ask(manager, projectId);
    const first = bench.fake.latest();
    first.options.handlers.onEvent(reading(sessionId, 'allowed_warning', 'seven_day', 0.97));
    first.options.handlers.onEvent(turnFinished(sessionId));
    expect(first.closed).toBe(false);
  });

  it('back to the preferred account once its window reset', () => {
    const { bench, manager, projectId } = setup();
    const { sessionId } = ask(manager, projectId);
    const first = bench.fake.latest();
    first.options.handlers.onEvent(initialized(sessionId));
    first.options.handlers.onEvent(reading(sessionId, 'rejected'));
    first.options.handlers.onEvent(turnFinished(sessionId, true));
    bench.fake.latest().options.handlers.onEvent(turnFinished(sessionId));

    bench.clock.advance(HOUR_MS * 2);
    ask(manager, projectId, 'Later the same day');
    expect(bench.fake.latest().options.configDirectory).toBeNull();
    expect(accountChanges(bench, sessionId).at(-1)).toMatchObject({
      accountId: 'default',
      reason: 'preferred_back',
    });
  });

  it('with every account past its limit the turn fails as the engine said, and the conversation says when one comes back', () => {
    const { bench, manager, projectId, personalId } = setup();
    manager.updateAccount(personalId, { enabled: false });
    const { sessionId, requestId } = ask(manager, projectId);
    const first = bench.fake.latest();
    first.options.handlers.onEvent(reading(sessionId, 'rejected'));
    first.options.handlers.onEvent(turnFinished(sessionId, true));

    expect(bench.fake.started).toHaveLength(1);
    expect(manager.snapshot().requests[requestId]?.state).toBe('failed');
    const notices = eventsOf(bench, sessionId).flatMap((event) =>
      event.type === 'session.notice' ? [event.payload] : [],
    );
    expect(notices).toMatchObject([{ code: 'accounts_exhausted', text: IN_ONE_HOUR }]);
  });

  it('with every account past its limit the person is called, once, and told why', () => {
    const { bench, manager, projectId, personalId } = setup();
    manager.updateAccount(personalId, { enabled: false });
    const { sessionId } = ask(manager, projectId);
    const first = bench.fake.latest();
    first.options.handlers.onEvent(reading(sessionId, 'rejected'));
    first.options.handlers.onEvent(turnFinished(sessionId, true));
    expect(bench.alerts.map((alert) => alert.body)).toEqual([
      'Shop: todas as contas chegaram ao limite e o agente parou.',
    ]);
  });

  it('a session that moved to another account and kept working calls nobody', () => {
    const { bench, manager, projectId } = setup();
    const { sessionId } = ask(manager, projectId);
    const first = bench.fake.latest();
    first.options.handlers.onEvent(reading(sessionId, 'rejected'));
    first.options.handlers.onEvent(turnFinished(sessionId, true));
    expect(bench.alerts).toEqual([]);
  });

  it('a turn the person interrupted is not continued on another account', () => {
    const { bench, manager, projectId } = setup();
    const { sessionId } = ask(manager, projectId);
    const first = bench.fake.latest();
    first.options.handlers.onEvent(reading(sessionId, 'rejected'));
    void manager.interrupt(sessionId);
    first.options.handlers.onEvent(turnFinished(sessionId, true));
    expect(bench.fake.started).toHaveLength(1);
  });

  it('a session that still owes a queued request stays where it is until that one ends', () => {
    const { bench, manager, projectId } = setup();
    const { sessionId } = ask(manager, projectId);
    ask(manager, projectId, 'Queued behind the first');
    const first = bench.fake.latest();
    first.options.handlers.onEvent(reading(sessionId, 'allowed', 'five_hour', 0.95));
    first.options.handlers.onEvent({
      ...turnFinished(sessionId),
      payload: {
        ...turnFinished(sessionId).payload,
        answeredMessageIds: [first.sent[0]?.messageId ?? ''],
      },
    } as DomainEvent);
    expect(first.closed).toBe(false);
    first.options.handlers.onEvent(turnFinished(sessionId));
    expect(first.closed).toBe(true);
  });

  it('a session with an agent still running in the background is not taken off its account', () => {
    const { bench, manager, projectId } = setup();
    const { sessionId } = ask(manager, projectId);
    const first = bench.fake.latest();
    first.options.handlers.onEvent({
      type: 'agent.spawned',
      payload: {
        sessionId,
        agentId: 'watcher',
        toolUseId: 'tool-9',
        parentAgentId: null,
        name: 'watcher',
        description: 'Watch the pipeline',
        agentType: 'general-purpose',
        taskType: 'local_agent',
        requestedModel: null,
        requestedEffort: null,
        background: true,
      },
    });
    first.options.handlers.onEvent(reading(sessionId, 'allowed', 'five_hour', 0.95));
    first.options.handlers.onEvent(turnFinished(sessionId));
    expect(first.closed).toBe(false);
  });

  it('a session with a watcher running in the background is not taken off its account', () => {
    const { bench, manager, projectId } = setup();
    const { sessionId } = ask(manager, projectId);
    const first = bench.fake.latest();
    first.options.handlers.onEvent({
      type: 'background.started',
      payload: {
        sessionId,
        taskId: 'w1',
        toolUseId: null,
        description: 'Watch my open reviews',
        taskType: 'local_bash',
      },
    });
    first.options.handlers.onEvent(reading(sessionId, 'allowed', 'five_hour', 0.95));
    first.options.handlers.onEvent(turnFinished(sessionId));
    expect(first.closed).toBe(false);
  });

  it('a session moved in the middle of a turn records that its background work stopped', () => {
    const { bench, manager, projectId } = setup();
    const { sessionId } = ask(manager, projectId);
    const first = bench.fake.latest();
    first.options.handlers.onEvent({
      type: 'background.started',
      payload: {
        sessionId,
        taskId: 'w1',
        toolUseId: null,
        description: 'Watch my open reviews',
        taskType: 'local_bash',
      },
    });
    first.options.handlers.onEvent(reading(sessionId, 'rejected'));
    first.options.handlers.onEvent(turnFinished(sessionId, true));
    expect(manager.snapshot().sessions[sessionId]?.runningBackgroundIds).toEqual([]);
    const ended = eventsOf(bench, sessionId).flatMap((event) =>
      event.type === 'background.finished' ? [event.payload] : [],
    );
    expect(ended).toMatchObject([{ taskId: 'w1', status: 'stopped' }]);
  });

  it('with the automatic move turned off the session stays on its account', () => {
    const { bench, manager, projectId } = setup();
    manager.updateSettings({ accountSwitching: { automatic: false, sessionThreshold: 0.9 } });
    const { sessionId } = ask(manager, projectId);
    const first = bench.fake.latest();
    first.options.handlers.onEvent(reading(sessionId, 'rejected'));
    first.options.handlers.onEvent(turnFinished(sessionId, true));
    expect(bench.fake.started).toHaveLength(1);
    expect(first.closed).toBe(false);
  });

  it('an account running on extra usage is left at the end of the turn, not in the middle of it', () => {
    const { bench, manager, projectId } = setup();
    const { sessionId, requestId } = ask(manager, projectId);
    const first = bench.fake.latest();
    first.options.handlers.onEvent({
      type: 'usage.rate_limited',
      payload: {
        sessionId,
        status: 'rejected',
        resetsAt: IN_ONE_HOUR,
        limitType: 'five_hour',
        usingOverage: true,
      },
    });
    first.options.handlers.onEvent(turnFinished(sessionId));
    expect(manager.snapshot().requests[requestId]?.state).toBe('done');
    expect(first.closed).toBe(true);
    expect(bench.fake.started).toHaveLength(1);
  });
});

describe('reopening a session that had work in the background', () => {
  function armWatcher(bench: TestBench, sessionId: string): void {
    const { handlers } = bench.fake.latest().options;
    handlers.onEvent(initialized(sessionId));
    handlers.onEvent({
      type: 'tool.started',
      payload: {
        sessionId,
        toolUseId: 'tool-1',
        agentToolUseId: null,
        name: 'Bash',
        input: { command: 'python3 watch_reviews.py', run_in_background: true },
      },
    });
    handlers.onEvent({
      type: 'background.started',
      payload: {
        sessionId,
        taskId: 'w1',
        toolUseId: 'tool-1',
        description: 'Watch my open reviews',
        taskType: 'local_bash',
      },
    });
    handlers.onEvent(turnFinished(sessionId));
  }

  it('a session that starts for the first time is told nothing about a reopening', () => {
    const { bench, manager, projectId } = setup();
    ask(manager, projectId);
    expect(bench.fake.latest().options.instructions).not.toContain('reopened in a new process');
  });

  it('after the service restarts, the agent is told which watcher stopped, with its command', () => {
    const { bench, manager, projectId } = setup();
    const { sessionId } = ask(manager, projectId);
    armWatcher(bench, sessionId);
    manager.shutdown();

    const restarted = bench.newManager();
    expect(restarted.snapshot().sessions[sessionId]?.runningBackgroundIds).toEqual([]);
    ask(restarted, projectId, 'continua');
    const { instructions, resumeClaudeSessionId } = bench.fake.latest().options;
    expect(resumeClaudeSessionId).toBe('claude-42');
    expect(instructions).toContain('reopened in a new process');
    expect(instructions).toContain('- Watch my open reviews: `python3 watch_reviews.py`');
  });

  it('the same watcher is not handed back on the reopening after that', () => {
    const { bench, manager, projectId } = setup();
    const { sessionId } = ask(manager, projectId);
    armWatcher(bench, sessionId);
    manager.shutdown();

    const second = bench.newManager();
    ask(second, projectId, 'continua');
    bench.fake.latest().options.handlers.onEvent(turnFinished(sessionId));
    second.shutdown();

    const third = bench.newManager();
    ask(third, projectId, 'continua de novo');
    const { instructions } = bench.fake.latest().options;
    expect(instructions).toContain('reopened in a new process');
    expect(instructions).toContain('The panel has no list of what was running');
  });

  it('a service that died without closing its sessions still hands the watcher back', () => {
    const { bench, manager, projectId } = setup();
    const { sessionId } = ask(manager, projectId);
    armWatcher(bench, sessionId);

    const afterCrash = bench.newManager();
    expect(afterCrash.snapshot().sessions[sessionId]?.runningBackgroundIds).toEqual([]);
    ask(afterCrash, projectId, 'continua');
    expect(bench.fake.latest().options.instructions).toContain('- Watch my open reviews');
  });
});

describe('the cost a reopened session starts from', () => {
  it('the engine is told what the conversation had cost, so the next total is not counted twice', () => {
    const { bench, manager, projectId } = setup();
    const { sessionId } = ask(manager, projectId);
    expect(bench.fake.latest().options.costSoFarUsd).toBe(0);
    bench.fake.latest().options.handlers.onEvent(initialized(sessionId));
    bench.fake.latest().options.handlers.onEvent(turnFinished(sessionId));
    manager.shutdown();

    const restarted = bench.newManager();
    ask(restarted, projectId, 'continua');
    expect(bench.fake.latest().options.costSoFarUsd).toBeCloseTo(0.1);
  });
});

describe('how much of the plan each account used', () => {
  const company = {
    organization: 'Shop',
    plan: 'team',
    email: 'me@shop.test',
    authentication: null,
  };
  const window = (utilization: number) => ({
    limitType: 'five_hour',
    label: null,
    utilization,
    resetsAt: '2026-11-25T16:00:00.000Z',
  });

  it('checking an account also records the usage of its plan', async () => {
    const { bench, manager } = setup();
    bench.fake.signedIn.set(MACHINE_LOGIN, company);
    bench.fake.usage.set(MACHINE_LOGIN, { windows: [window(0.42)] });
    await manager.checkAccount('default');
    expect(manager.snapshot().limits.default?.five_hour).toMatchObject({
      status: 'allowed',
      utilization: 0.42,
    });
  });

  it('checking again with nothing changed records nothing new', async () => {
    const { bench, manager } = setup();
    bench.fake.signedIn.set(MACHINE_LOGIN, company);
    bench.fake.usage.set(MACHINE_LOGIN, { windows: [window(0.42)] });
    await manager.checkAccount('default');
    const eventsBefore = bench.store.lastEventId();
    await manager.checkAccount('default');
    expect(bench.store.lastEventId()).toBe(eventsBefore);
    bench.fake.usage.set(MACHINE_LOGIN, { windows: [window(0.5)] });
    await manager.checkAccount('default');
    expect(bench.store.lastEventId()).toBe(eventsBefore + 1);
  });

  it('the usage read by itself moves the next request off an account near its limit', async () => {
    const { bench, manager, projectId, personalFolder } = setup();
    bench.fake.signedIn.set(MACHINE_LOGIN, company);
    bench.fake.usage.set(MACHINE_LOGIN, { windows: [window(0.95)] });
    await manager.refreshAccounts();
    ask(manager, projectId);
    expect(bench.fake.latest().options.configDirectory).toBe(personalFolder);
  });

  it('refreshing skips an account that is turned off, and a failing check does not stop the others', async () => {
    const { bench, manager, personalId, personalFolder } = setup();
    manager.updateAccount(personalId, { enabled: false });
    bench.fake.signedIn.set(personalFolder, { ...company, plan: 'max' });
    bench.fake.signedIn.set(MACHINE_LOGIN, company);
    await manager.refreshAccounts();
    const { accounts } = manager.snapshot();
    expect(accounts.default?.identity).toMatchObject({ plan: 'team' });
    expect(accounts[personalId]?.identity).toBeNull();
  });

  it('a turn the engine ended with its limit message moves the session, even without a limit reading', () => {
    const { bench, manager, projectId, personalFolder } = setup();
    const { sessionId } = ask(manager, projectId);
    const first = bench.fake.latest();
    first.options.handlers.onEvent(initialized(sessionId));
    first.options.handlers.onEvent({
      ...turnFinished(sessionId),
      payload: { ...turnFinished(sessionId).payload, limitReached: true },
    } as DomainEvent);
    expect(first.closed).toBe(true);
    expect(bench.fake.latest().options.configDirectory).toBe(personalFolder);
  });
});
