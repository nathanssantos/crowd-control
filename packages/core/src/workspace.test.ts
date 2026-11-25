import type {
  Account,
  AttentionItem,
  DomainEvent,
  Pending,
  Project,
} from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { envelopes, FIXTURE_TIME } from './fixtures.ts';
import {
  accountsInOrder,
  applyToWorkspace,
  attentionInOrder,
  emptyWorkspace,
  dismissedPendings,
  engineInForce,
  limitsInEffect,
  panelWaiting,
  pendingsInOrder,
  PREVIEW_LENGTH,
  waitingCount,
  waitingSignature,
} from './workspace.ts';

const project: Project = { id: 'p1', name: 'Shop', path: '/repos/shop', createdAt: FIXTURE_TIME };

function question(id: string, createdAt: string): AttentionItem {
  return {
    id,
    kind: 'question',
    sessionId: 's1',
    projectId: 'p1',
    toolName: 'AskUserQuestion',
    toolUseId: `tool-${id}`,
    agentId: null,
    asker: { agentId: null, name: null, agentType: null, model: null, effort: null },
    title: 'Which base?',
    description: '',
    input: {},
    questions: [],
    canRemember: false,
    startsOnDecline: false,
    createdAt,
  };
}

function workspaceAfter(events: DomainEvent[]) {
  return envelopes('workspace', events).reduce(applyToWorkspace, emptyWorkspace());
}

const started: DomainEvent[] = [
  { type: 'project.registered', payload: { project } },
  {
    type: 'session.started',
    payload: {
      sessionId: 's1',
      projectId: 'p1',
      title: 'Shop',
      main: true,
      startedAt: FIXTURE_TIME,
    },
  },
];

describe('workspace projection', () => {
  it('the main session of a project becomes its agent', () => {
    expect(workspaceAfter(started).projects.p1?.mainSessionId).toBe('s1');
  });

  it('a parallel session leaves the project agent untouched', () => {
    const state = workspaceAfter([
      ...started,
      {
        type: 'session.started',
        payload: {
          sessionId: 's2',
          projectId: 'p1',
          title: 'Side',
          main: false,
          startedAt: FIXTURE_TIME,
        },
      },
    ]);
    expect(state.projects.p1?.mainSessionId).toBe('s1');
  });

  it('a request is queued until its state changes', () => {
    const request = {
      id: 'r1',
      projectId: 'p1',
      sessionId: 's1',
      text: 'Finish this',
      attachments: [],
      createdAt: FIXTURE_TIME,
    };
    const queued = workspaceAfter([...started, { type: 'request.created', payload: { request } }]);
    expect(queued.requests.r1?.state).toBe('queued');
    const running = workspaceAfter([
      ...started,
      { type: 'request.created', payload: { request } },
      { type: 'request.state_changed', payload: { requestId: 'r1', state: 'running' } },
    ]);
    expect(running.requests.r1?.state).toBe('running');
  });

  it('an answered question leaves the attention inbox', () => {
    const state = workspaceAfter([
      ...started,
      { type: 'attention.raised', payload: { item: question('a1', FIXTURE_TIME) } },
      {
        type: 'attention.resolved',
        payload: {
          attentionId: 'a1',
          sessionId: 's1',
          resolution: { decision: 'deny', message: '' },
          reason: 'answered',
        },
      },
    ]);
    expect(attentionInOrder(state)).toEqual([]);
  });

  it('the attention inbox lists the oldest pending item first', () => {
    const state = workspaceAfter([
      ...started,
      { type: 'attention.raised', payload: { item: question('late', '2026-11-25T12:05:00.000Z') } },
      {
        type: 'attention.raised',
        payload: { item: question('early', '2026-11-25T12:01:00.000Z') },
      },
    ]);
    expect(attentionInOrder(state).map((item) => item.id)).toEqual(['early', 'late']);
  });

  it('the session cost adds every finished turn', () => {
    const turn = (costUsd: number): DomainEvent => ({
      type: 'turn.finished',
      payload: {
        sessionId: 's1',
        outcome: 'success',
        isError: false,
        result: '',
        costUsd,
        durationMs: 1,
        turns: 1,
        inputTokens: 1,
        outputTokens: 1,
      },
    });
    expect(workspaceAfter([...started, turn(0.25), turn(0.5)]).sessions.s1?.costUsd).toBe(0.75);
  });

  it('a subagent message does not replace the preview of the project agent', () => {
    const state = workspaceAfter([
      ...started,
      {
        type: 'message.assistant',
        payload: {
          sessionId: 's1',
          messageId: 'm1',
          agentToolUseId: null,
          kind: 'text',
          text: 'Main says',
        },
      },
      {
        type: 'message.assistant',
        payload: {
          sessionId: 's1',
          messageId: 'm2',
          agentToolUseId: 'tool-9',
          kind: 'text',
          text: 'Sub says',
        },
      },
    ]);
    expect(state.sessions.s1?.preview).toBe('Main says');
  });

  it('a long message is clipped in the preview', () => {
    const state = workspaceAfter([
      ...started,
      {
        type: 'message.user',
        payload: {
          sessionId: 's1',
          messageId: 'm1',
          requestId: null,
          text: 'x'.repeat(500),
          attachments: [],
        },
      },
    ]);
    expect(state.sessions.s1?.preview).toHaveLength(PREVIEW_LENGTH);
  });

  it('a running subagent is counted until it finishes', () => {
    const spawned: DomainEvent = {
      type: 'agent.spawned',
      payload: {
        sessionId: 's1',
        agentId: 'ag1',
        toolUseId: 'tool-1',
        parentAgentId: null,
        name: null,
        description: 'review',
        agentType: 'code-review',
        taskType: 'local_agent',
        requestedModel: null,
        requestedEffort: null,
        background: true,
      },
    };
    expect(workspaceAfter([...started, spawned]).sessions.s1?.runningAgentIds).toEqual(['ag1']);
    const finished = workspaceAfter([
      ...started,
      spawned,
      {
        type: 'agent.finished',
        payload: { sessionId: 's1', agentId: 'ag1', status: 'completed', summary: '' },
      },
    ]);
    expect(finished.sessions.s1?.runningAgentIds).toEqual([]);
  });
});

describe('settings and adopted conversations', () => {
  it('a new workspace asks before acting, alerts the person and has the two engine profiles', () => {
    expect(emptyWorkspace().settings).toEqual({
      defaultPermissionMode: 'default',
      alertsEnabled: true,
      profiles: {
        complex: { model: 'opus', effort: 'xhigh' },
        simple: { model: 'opus', effort: 'medium' },
      },
      defaultProfile: 'complex',
    });
  });

  it('changed settings replace the previous ones', () => {
    const state = workspaceAfter([
      {
        type: 'workspace.settings_changed',
        payload: {
          settings: {
            defaultPermissionMode: 'auto',
            alertsEnabled: false,
            profiles: {
              complex: { model: 'fable', effort: 'max' },
              simple: { model: 'haiku', effort: 'low' },
            },
            defaultProfile: 'simple',
          },
        },
      },
    ]);
    expect(state.settings).toMatchObject({
      defaultPermissionMode: 'auto',
      alertsEnabled: false,
      profiles: { simple: { model: 'haiku', effort: 'low' } },
      defaultProfile: 'simple',
    });
  });

  it('a session adopted from the history already knows which conversation it continues', () => {
    const state = workspaceAfter([
      { type: 'project.registered', payload: { project } },
      {
        type: 'session.started',
        payload: {
          sessionId: 's9',
          projectId: 'p1',
          title: 'Old talk',
          main: true,
          startedAt: FIXTURE_TIME,
          claudeSessionId: 'claude-old',
          forkOnResume: true,
        },
      },
    ]);
    expect(state.sessions.s9).toMatchObject({ claudeSessionId: 'claude-old', forkOnResume: true });
    expect(state.projects.p1?.mainSessionId).toBe('s9');
  });

  it('a fork stops being pending once the engine reports the new conversation', () => {
    const state = workspaceAfter([
      { type: 'project.registered', payload: { project } },
      {
        type: 'session.started',
        payload: {
          sessionId: 's9',
          projectId: 'p1',
          title: 'Old talk',
          main: false,
          startedAt: FIXTURE_TIME,
          claudeSessionId: 'claude-old',
          forkOnResume: true,
        },
      },
      {
        type: 'session.initialized',
        payload: {
          sessionId: 's9',
          claudeSessionId: 'claude-forked',
          claudeCodeVersion: '2.1.332',
          model: 'model-main',
          effort: null,
          permissionMode: 'default',
          cwd: '/repos/shop',
          authentication: 'none',
          skills: [],
          slashCommands: [],
          agents: [],
          mcpServers: [],
        },
      },
    ]);
    expect(state.sessions.s9).toMatchObject({
      claudeSessionId: 'claude-forked',
      forkOnResume: false,
    });
  });
});

describe('engine chosen for a session', () => {
  it('a session keeps the profile, model and effort chosen for it, apart from what the engine reports', () => {
    const state = workspaceAfter([
      ...started,
      {
        type: 'session.engine_chosen',
        payload: { sessionId: 's1', profile: 'complex', model: 'opus', effort: 'xhigh' },
      },
    ]);
    expect(state.sessions.s1).toMatchObject({
      profile: 'complex',
      chosenModel: 'opus',
      chosenEffort: 'xhigh',
      model: null,
    });
  });

  it('the last choice wins', () => {
    const state = workspaceAfter([
      ...started,
      {
        type: 'session.engine_chosen',
        payload: { sessionId: 's1', profile: 'complex', model: 'opus', effort: 'xhigh' },
      },
      {
        type: 'session.engine_chosen',
        payload: { sessionId: 's1', profile: 'custom', model: 'haiku', effort: null },
      },
    ]);
    expect(state.sessions.s1).toMatchObject({
      profile: 'custom',
      chosenModel: 'haiku',
      chosenEffort: null,
    });
  });
});

describe('removing a project', () => {
  it('takes its sessions, requests and pending items off the panel and leaves the other projects alone', () => {
    const other: Project = {
      id: 'p2',
      name: 'Stock',
      path: '/repos/stock',
      createdAt: FIXTURE_TIME,
    };
    const request = {
      id: 'r1',
      projectId: 'p1',
      sessionId: 's1',
      text: 'Finish this',
      attachments: [],
      createdAt: FIXTURE_TIME,
    };
    const state = workspaceAfter([
      ...started,
      { type: 'project.registered', payload: { project: other } },
      {
        type: 'session.started',
        payload: {
          sessionId: 's2',
          projectId: 'p2',
          title: 'Stock',
          main: true,
          startedAt: FIXTURE_TIME,
        },
      },
      { type: 'request.created', payload: { request } },
      { type: 'attention.raised', payload: { item: question('a1', FIXTURE_TIME) } },
      { type: 'project.removed', payload: { projectId: 'p1' } },
    ]);
    expect(Object.keys(state.projects)).toEqual(['p2']);
    expect(Object.keys(state.sessions)).toEqual(['s2']);
    expect(state.requests).toEqual({});
    expect(state.attention).toEqual({});
  });
});

describe('the limits of the plan', () => {
  function limited(
    limitType: string | null,
    status: string,
    utilization: number | null,
    resetsAt: string | null,
  ): DomainEvent {
    return {
      type: 'usage.rate_limited',
      payload: { sessionId: 's1', status, resetsAt, limitType, utilization, usingOverage: false },
    };
  }

  it('the panel keeps the last reading of each kind of limit', () => {
    const state = workspaceAfter([
      ...started,
      limited('five_hour', 'allowed', 0.4, '2026-11-25T16:00:00.000Z'),
      limited('seven_day', 'allowed_warning', 0.91, '2026-11-28T16:00:00.000Z'),
      limited('five_hour', 'rejected', 1, '2026-11-25T16:00:00.000Z'),
    ]);
    expect(state.limits.default?.five_hour).toMatchObject({ status: 'rejected', utilization: 1 });
    expect(state.limits.default?.seven_day).toMatchObject({
      status: 'allowed_warning',
      utilization: 0.91,
    });
    expect(state.sessions.s1?.rateLimit).toEqual({
      status: 'rejected',
      resetsAt: '2026-11-25T16:00:00.000Z',
    });
  });

  it('a reading from an older log that says nothing but room is not kept', () => {
    const state = workspaceAfter([
      ...started,
      {
        type: 'usage.rate_limited',
        payload: { sessionId: 's1', status: 'allowed', resetsAt: null },
      },
    ]);
    expect(state.limits.default?.unknown).toBeUndefined();
  });

  it('a reading from an older log that says the limit was reached is kept as unknown', () => {
    const state = workspaceAfter([
      ...started,
      {
        type: 'usage.rate_limited',
        payload: { sessionId: 's1', status: 'rejected', resetsAt: null },
      },
    ]);
    expect(state.limits.default?.unknown).toMatchObject({ status: 'rejected', utilization: null });
  });

  it('a limit whose window already reset is no longer in effect', () => {
    const state = workspaceAfter([
      ...started,
      limited('five_hour', 'rejected', 1, '2026-11-25T16:00:00.000Z'),
      limited('seven_day', 'allowed', 0.5, '2026-11-28T16:00:00.000Z'),
    ]);
    const at = (time: string) =>
      limitsInEffect(state, 'default', new Date(time)).map((limit) => limit.limitType);
    expect(at('2026-11-25T15:00:00.000Z')).toEqual(['five_hour', 'seven_day']);
    expect(at('2026-11-25T17:00:00.000Z')).toEqual(['seven_day']);
  });
});

describe('the accounts of the panel', () => {
  const personal: Account = {
    id: 'personal',
    label: 'Personal',
    configDirectory: '/accounts/personal',
    enabled: true,
    allowedProjectIds: null,
    identity: null,
  };
  const saved: DomainEvent = { type: 'account.saved', payload: { account: personal } };

  function movedTo(accountId: string): DomainEvent {
    return {
      type: 'session.account_changed',
      payload: {
        sessionId: 's1',
        accountId,
        previousAccountId: null,
        reason: 'started',
        limitType: null,
        resetsAt: null,
      },
    };
  }

  function reading(status: string, limitType: string, accountId?: string): DomainEvent {
    return {
      type: 'usage.rate_limited',
      payload: {
        sessionId: 's1',
        status,
        resetsAt: null,
        limitType,
        ...(accountId ? { accountId } : {}),
      },
    };
  }

  it('out of the box there is the account of the machine, first in the order', () => {
    expect(accountsInOrder(emptyWorkspace()).map((account) => account.id)).toEqual(['default']);
  });

  it('a saved account goes to the end of the order, and saving it again keeps its place', () => {
    const renamed: DomainEvent = {
      type: 'account.saved',
      payload: { account: { ...personal, label: 'Mine' } },
    };
    const state = workspaceAfter([saved, renamed]);
    expect(accountsInOrder(state).map((account) => [account.id, account.label])).toEqual([
      ['default', ''],
      ['personal', 'Mine'],
    ]);
  });

  it('the order is the one the person set, and an account left out of it keeps its place after', () => {
    const state = workspaceAfter([
      saved,
      { type: 'accounts.ordered', payload: { accountIds: ['personal', 'gone'] } },
    ]);
    expect(state.accountOrder).toEqual(['personal', 'default']);
  });

  it('a removed account leaves the order and takes its limit readings, but the machine one stays', () => {
    const state = workspaceAfter([
      ...started,
      saved,
      movedTo('personal'),
      reading('allowed', 'five_hour'),
      { type: 'account.removed', payload: { accountId: 'personal' } },
      { type: 'account.removed', payload: { accountId: 'default' } },
    ]);
    expect(state.accountOrder).toEqual(['default']);
    expect(state.limits).toEqual({});
  });

  it('a limit reading counts for the account the session runs on, unless the reading names another', () => {
    const state = workspaceAfter([
      ...started,
      saved,
      movedTo('personal'),
      reading('allowed_warning', 'five_hour'),
      reading('rejected', 'seven_day', 'default'),
    ]);
    expect(state.sessions.s1?.accountId).toBe('personal');
    expect(Object.keys(state.limits.personal ?? {})).toEqual(['five_hour']);
    expect(Object.keys(state.limits.default ?? {})).toEqual(['seven_day']);
  });
});

describe('what a session has running in the background', () => {
  it('counts while it runs and stops counting when it ends', () => {
    const start: DomainEvent = {
      type: 'background.started',
      payload: {
        sessionId: 's1',
        taskId: 'w1',
        toolUseId: null,
        description: 'Watch my open reviews',
        taskType: 'local_bash',
      },
    };
    const end: DomainEvent = {
      type: 'background.finished',
      payload: { sessionId: 's1', taskId: 'w1', status: 'completed', summary: '' },
    };
    expect(workspaceAfter([...started, start, start]).sessions.s1?.runningBackgroundIds).toEqual([
      'w1',
    ]);
    expect(workspaceAfter([...started, start, end]).sessions.s1?.runningBackgroundIds).toEqual([]);
  });
});

describe('what waits for the person outside the agents', () => {
  const thread: Pending = {
    id: 'code:open_threads:456',
    projectId: 'p1',
    source: 'code',
    kind: 'open_threads',
    reference: '#456',
    title: 'feat: supplier form',
    url: 'https://example.test/pull/456',
    count: 2,
    detail: null,
    stale: false,
  };

  it('the pending items of a project are the last ones the service found, and they replace the earlier ones', () => {
    const state = workspaceAfter([
      ...started,
      { type: 'pendings.changed', payload: { projectId: 'p1', pendings: [thread] } },
      {
        type: 'pendings.changed',
        payload: { projectId: 'p1', pendings: [{ ...thread, count: 1 }] },
      },
    ]);
    expect(pendingsInOrder(state)).toEqual([{ ...thread, count: 1 }]);
    expect(waitingCount(state)).toBe(1);
  });

  it('they are counted together with what the agents ask', () => {
    const state = workspaceAfter([
      ...started,
      { type: 'attention.raised', payload: { item: question('a1', FIXTURE_TIME) } },
      { type: 'pendings.changed', payload: { projectId: 'p1', pendings: [thread] } },
    ]);
    expect(waitingCount(state)).toBe(2);
  });

  it('the pending items of an unknown project are ignored, and removing a project takes its own', () => {
    const state = workspaceAfter([
      ...started,
      { type: 'pendings.changed', payload: { projectId: 'nope', pendings: [thread] } },
      { type: 'pendings.changed', payload: { projectId: 'p1', pendings: [thread] } },
      { type: 'project.removed', payload: { projectId: 'p1' } },
    ]);
    expect(state.pendings).toEqual({});
  });
});

describe('what the panel itself needs from the person', () => {
  const personal: Account = {
    id: 'personal',
    label: 'Personal',
    configDirectory: '/accounts/personal',
    enabled: true,
    allowedProjectIds: null,
    identity: null,
  };

  it('a session that stopped with an error waits until the person looks at it', () => {
    const state = workspaceAfter([
      ...started,
      { type: 'session.failed', payload: { sessionId: 's1', message: 'the engine exited' } },
    ]);
    expect(panelWaiting(state)).toMatchObject([
      { kind: 'session_failed', sessionId: 's1', projectId: 'p1' },
    ]);
    expect(waitingCount(state)).toBe(1);
  });

  it('an account nobody signed in to waits, and stops waiting once it has an identity or is turned off', () => {
    const saved = (account: Account): DomainEvent => ({
      type: 'account.saved',
      payload: { account },
    });
    expect(panelWaiting(workspaceAfter([saved(personal)]))).toMatchObject([
      { kind: 'account_signed_out', accountId: 'personal', label: 'Personal' },
    ]);
    const signedIn = {
      ...personal,
      identity: {
        organization: null,
        plan: 'max',
        email: null,
        authentication: null,
        checkedAt: FIXTURE_TIME,
      },
    };
    expect(panelWaiting(workspaceAfter([saved(signedIn)]))).toEqual([]);
    expect(panelWaiting(workspaceAfter([saved({ ...personal, enabled: false })]))).toEqual([]);
  });

  it('the account of the machine never asks for a sign-in', () => {
    expect(panelWaiting(emptyWorkspace())).toEqual([]);
  });
});

describe('the usage of the plan, read for an account', () => {
  function read(
    utilization: number,
    limitType = 'five_hour',
    label: string | null = null,
  ): DomainEvent {
    return {
      type: 'account.usage_read',
      payload: {
        accountId: 'default',
        windows: [{ limitType, label, utilization, resetsAt: '2026-11-25T16:00:00.000Z' }],
      },
    };
  }

  it('a notice with room that names no window and gives no number is not a window', () => {
    const started: DomainEvent = {
      type: 'usage.rate_limited',
      payload: { sessionId: 's1', status: 'allowed', resetsAt: '2026-11-28T16:00:00.000Z' },
    };
    expect(Object.keys(workspaceAfter([started]).limits.default ?? {})).toEqual([]);
    const refused: DomainEvent = {
      type: 'usage.rate_limited',
      payload: { sessionId: 's1', status: 'rejected', resetsAt: '2026-11-28T16:00:00.000Z' },
    };
    expect(Object.keys(workspaceAfter([refused]).limits.default ?? {})).toEqual(['unknown']);
    expect(Object.keys(workspaceAfter([refused, started]).limits.default ?? {})).toEqual([]);
  });

  it('each window keeps its last reading, with room or reached by the number itself', () => {
    const state = workspaceAfter([read(0.42), read(1, 'model:Fable', 'Fable')]);
    expect(state.limits.default?.five_hour).toMatchObject({ status: 'allowed', utilization: 0.42 });
    expect(state.limits.default?.['model:Fable']).toMatchObject({
      status: 'rejected',
      utilization: 1,
      label: 'Fable',
    });
  });

  it('a new reading with room clears a limit the engine had reported as reached', () => {
    const state = workspaceAfter([
      ...started,
      {
        type: 'usage.rate_limited',
        payload: { sessionId: 's1', status: 'rejected', resetsAt: null, limitType: 'five_hour' },
      },
      read(0.05),
    ]);
    expect(state.limits.default?.five_hour).toMatchObject({ status: 'allowed', utilization: 0.05 });
  });

  it('a reading for an account the panel does not have is ignored', () => {
    const state = workspaceAfter([
      {
        type: 'account.usage_read',
        payload: { accountId: 'gone', windows: [] },
      },
    ]);
    expect(state.limits).toEqual({});
  });

  function warnedWithoutTheNumber(limitType: string): DomainEvent {
    return {
      type: 'usage.rate_limited',
      payload: {
        sessionId: 's1',
        status: 'allowed',
        resetsAt: '2026-11-25T16:00:00.000Z',
        limitType,
      },
    };
  }

  it('a warning from the engine without the number keeps the percentage read for that window', () => {
    const state = workspaceAfter([
      ...started,
      read(0.57, 'seven_day'),
      read(0.93, 'model:Fable', 'Fable'),
      warnedWithoutTheNumber('seven_day'),
      warnedWithoutTheNumber('model:Fable'),
    ]);
    expect(state.limits.default?.seven_day).toMatchObject({ status: 'allowed', utilization: 0.57 });
    expect(state.limits.default?.['model:Fable']).toMatchObject({
      utilization: 0.93,
      label: 'Fable',
    });
  });

  it('a warning that brings its own number replaces the percentage read before', () => {
    const state = workspaceAfter([
      ...started,
      read(0.57, 'seven_day'),
      {
        type: 'usage.rate_limited',
        payload: {
          sessionId: 's1',
          status: 'allowed_warning',
          resetsAt: '2026-11-25T16:00:00.000Z',
          limitType: 'seven_day',
          utilization: 0.8,
        },
      },
    ]);
    expect(state.limits.default?.seven_day).toMatchObject({ utilization: 0.8 });
  });

  it('a warning for a window that already reset does not bring the old percentage back', () => {
    const state = workspaceAfter([
      ...started,
      {
        type: 'account.usage_read',
        payload: {
          accountId: 'default',
          windows: [
            {
              limitType: 'seven_day',
              label: null,
              utilization: 0.57,
              resetsAt: '2026-11-25T11:00:00.000Z',
            },
          ],
        },
      },
      warnedWithoutTheNumber('seven_day'),
    ]);
    expect(state.limits.default?.seven_day).toMatchObject({ utilization: null });
  });
});

describe('the engine in force for a session', () => {
  const started: DomainEvent = {
    type: 'session.started',
    payload: {
      sessionId: 's1',
      projectId: 'p1',
      title: 'Shop',
      main: true,
      startedAt: FIXTURE_TIME,
      claudeSessionId: null,
      forkOnResume: false,
    },
  };

  function initialized(effort: string | null): DomainEvent {
    return {
      type: 'session.initialized',
      payload: {
        sessionId: 's1',
        claudeSessionId: 'c1',
        claudeCodeVersion: '2.1.332',
        model: 'model-main',
        effort,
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

  const effortSeen: DomainEvent = {
    type: 'agent.observed',
    payload: { sessionId: 's1', agentId: null, agentToolUseId: null, model: null, effort: 'xhigh' },
  };

  const chosen: DomainEvent = {
    type: 'session.engine_chosen',
    payload: { sessionId: 's1', profile: 'complex', model: 'opus', effort: 'high' },
  };

  it('a conversation that wakes without saying its effort keeps the effort already seen', () => {
    const state = workspaceAfter([started, initialized(null), effortSeen, initialized(null)]);
    expect(state.sessions.s1?.effort).toBe('xhigh');
  });

  it('an effort the engine states replaces the one seen before', () => {
    const state = workspaceAfter([started, effortSeen, initialized('low')]);
    expect(state.sessions.s1?.effort).toBe('low');
  });

  it('before anything is seen, the effort in force is the one chosen for the session', () => {
    const session = workspaceAfter([started, chosen, initialized(null)]).sessions.s1;
    expect(session && engineInForce(session)).toEqual({
      model: 'model-main',
      effort: 'high',
      effortObserved: false,
    });
  });

  it('what was seen wins over what was chosen', () => {
    const session = workspaceAfter([started, chosen, initialized(null), effortSeen]).sessions.s1;
    expect(session && engineInForce(session)).toMatchObject({
      effort: 'xhigh',
      effortObserved: true,
    });
  });

  it('the conversation on screen may have seen more than the summary', () => {
    const session = workspaceAfter([started, chosen]).sessions.s1;
    expect(session && engineInForce(session, { model: 'model-live', effort: 'max' })).toEqual({
      model: 'model-live',
      effort: 'max',
      effortObserved: true,
    });
  });

  it('nothing chosen and nothing seen is the only case with no effort to show', () => {
    const session = workspaceAfter([started]).sessions.s1;
    expect(session && engineInForce(session)).toEqual({
      model: null,
      effort: null,
      effortObserved: false,
    });
  });
});

describe('what the person marks as handled in the waiting list', () => {
  const project: DomainEvent = {
    type: 'project.registered',
    payload: { project: { id: 'p1', name: 'Shop', path: '/repos/shop', createdAt: FIXTURE_TIME } },
  };

  function review(parts: Partial<Pending> = {}): Pending {
    return {
      id: 'code:review_requested:shop:7',
      projectId: 'p1',
      source: 'code',
      kind: 'review_requested',
      reference: '#7',
      title: 'Add the discount',
      url: 'https://code.test/7',
      count: null,
      detail: null,
      stale: false,
      ...parts,
    };
  }

  function found(...pendings: Pending[]): DomainEvent {
    return { type: 'pendings.changed', payload: { projectId: 'p1', pendings } };
  }

  function dismissed(state: ReturnType<typeof workspaceAfter>, key: string): DomainEvent {
    return {
      type: 'waiting.dismissed',
      payload: { key, signature: waitingSignature(state, key) ?? '' },
    };
  }

  const key = 'p1:code:review_requested:shop:7';

  it('leaves the list and the count, and is kept apart to be brought back', () => {
    const before = workspaceAfter([project, found(review())]);
    const state = workspaceAfter([project, found(review()), dismissed(before, key)]);
    expect(pendingsInOrder(state)).toEqual([]);
    expect(waitingCount(state)).toBe(0);
    expect(dismissedPendings(state)).toEqual([review()]);
    const restored = workspaceAfter([
      project,
      found(review()),
      dismissed(before, key),
      { type: 'waiting.restored', payload: { key } },
    ]);
    expect(pendingsInOrder(restored)).toEqual([review()]);
  });

  it('comes back by itself when it changes, for example with more open threads', () => {
    const before = workspaceAfter([project, found(review({ count: 1 }))]);
    const state = workspaceAfter([
      project,
      found(review({ count: 1 })),
      dismissed(before, key),
      found(review({ count: 2 })),
    ]);
    expect(pendingsInOrder(state).map((pending) => pending.count)).toEqual([2]);
  });

  it('a source that failed to answer does not bring it back', () => {
    const before = workspaceAfter([project, found(review())]);
    const state = workspaceAfter([
      project,
      found(review()),
      dismissed(before, key),
      found(review({ stale: true })),
    ]);
    expect(pendingsInOrder(state)).toEqual([]);
  });

  it('gone from the source, it is forgotten: the same item later waits again', () => {
    const before = workspaceAfter([project, found(review())]);
    const state = workspaceAfter([
      project,
      found(review()),
      dismissed(before, key),
      found(),
      found(review()),
    ]);
    expect(pendingsInOrder(state)).toEqual([review()]);
  });

  it('an item that is not in the list has no signature to dismiss', () => {
    expect(waitingSignature(workspaceAfter([project]), 'p1:nothing')).toBeNull();
  });
});

describe('how long the agent says its request will take', () => {
  const started: DomainEvent = {
    type: 'session.started',
    payload: {
      sessionId: 's1',
      projectId: 'p1',
      title: 'Shop',
      main: true,
      startedAt: FIXTURE_TIME,
      claudeSessionId: null,
      forkOnResume: false,
    },
  };

  function estimated(minutes: number, note = ''): DomainEvent {
    return { type: 'session.estimated', payload: { sessionId: 's1', minutes, note } };
  }

  function state(name: 'working' | 'waiting' | 'idle' | 'failed'): DomainEvent {
    return { type: 'session.state_changed', payload: { sessionId: 's1', state: name } };
  }

  it('is kept with the time it should end, and the latest one wins', () => {
    const session = workspaceAfter([
      started,
      state('working'),
      estimated(20),
      estimated(45, 'Gate.'),
    ]).sessions.s1;
    expect(session?.estimate).toMatchObject({ minutes: 45, note: 'Gate.' });
    const { saidAt = '', endsAt = '' } = session?.estimate ?? {};
    expect(Date.parse(endsAt) - Date.parse(saidAt)).toBe(45 * 60_000);
  });

  it('a question does not end it, the end of the work does', () => {
    const estimateAfter = (event: DomainEvent) =>
      workspaceAfter([started, estimated(20), event]).sessions.s1?.estimate ?? null;
    expect(estimateAfter(state('waiting'))?.minutes).toBe(20);
    expect(estimateAfter(state('idle'))).toBeNull();
    expect(estimateAfter(state('failed'))).toBeNull();
  });
});
