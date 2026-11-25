import type { DomainEvent, EventPayload } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { envelopes } from './fixtures.ts';
import { readyTaskIds } from './tasks.ts';
import {
  agentLabel,
  agentOfToolUse,
  agentsInOrder,
  agentsRunningFirst,
  applyToTranscript,
  emptyTranscript,
  identityOf,
  workToRelaunch,
} from './transcript.ts';

function transcriptAfter(events: DomainEvent[]) {
  return envelopes('session:s1', events).reduce(applyToTranscript, emptyTranscript('s1'));
}

function toolStarted(toolUseId: string, name: string, input: Record<string, unknown>): DomainEvent {
  return {
    type: 'tool.started',
    payload: { sessionId: 's1', toolUseId, agentToolUseId: null, name, input },
  };
}

function toolFinished(
  toolUseId: string,
  output: string,
  structured: Record<string, unknown> | null = null,
  isError = false,
): DomainEvent {
  return {
    type: 'tool.finished',
    payload: { sessionId: 's1', toolUseId, isError, output, truncated: false, structured },
  };
}

describe('transcript projection', () => {
  it('a finished tool updates its own item instead of adding another', () => {
    const state = transcriptAfter([
      toolStarted('t1', 'Bash', { command: 'ls' }),
      toolStarted('t2', 'Read', { file_path: 'a.ts' }),
      toolFinished('t1', 'a.ts'),
    ]);
    expect(state.items).toHaveLength(2);
    expect(state.items[0]).toMatchObject({
      kind: 'tool',
      id: 't1',
      status: 'done',
      output: 'a.ts',
    });
    expect(state.items[1]).toMatchObject({ kind: 'tool', id: 't2', status: 'running' });
  });

  it('events of another session are ignored', () => {
    const state = transcriptAfter([
      {
        type: 'message.user',
        payload: {
          sessionId: 'other',
          messageId: 'm1',
          requestId: null,
          text: 'hi',
          attachments: [],
        },
      },
    ]);
    expect(state.items).toEqual([]);
  });

  it('an event replayed after a reconnection is applied once', () => {
    const [event] = envelopes('session:s1', [
      {
        type: 'message.user',
        payload: { sessionId: 's1', messageId: 'm1', requestId: null, text: 'hi', attachments: [] },
      },
    ]);
    if (!event) throw new Error('fixture without event');
    const once = applyToTranscript(emptyTranscript('s1'), event);
    expect(applyToTranscript(once, event).items).toHaveLength(1);
  });

  it('a created task appears with the id the tool returned', () => {
    const state = transcriptAfter([
      toolStarted('t1', 'TaskCreate', { subject: 'Leave draft', description: '' }),
      toolFinished('t1', 'created', { task: { id: '7', subject: 'Leave draft' } }),
    ]);
    expect(state.tasks).toEqual([
      { id: '7', subject: 'Leave draft', activeForm: null, status: 'pending', blockedBy: [] },
    ]);
  });

  it('a task blocked by an unfinished task is not ready', () => {
    const state = transcriptAfter([
      toolStarted('t1', 'TaskCreate', { subject: 'Leave draft', description: '' }),
      toolFinished('t1', '', { task: { id: '1', subject: 'Leave draft' } }),
      toolStarted('t2', 'TaskCreate', { subject: 'Merge', description: '' }),
      toolFinished('t2', '', { task: { id: '2', subject: 'Merge' } }),
      toolStarted('t3', 'TaskUpdate', { taskId: '2', addBlockedBy: ['1'] }),
      toolFinished('t3', ''),
    ]);
    expect(readyTaskIds(state.tasks)).toEqual(['1']);
  });

  it('a task becomes ready when the task that blocks it completes', () => {
    const state = transcriptAfter([
      toolStarted('t1', 'TaskCreate', { subject: 'Leave draft', description: '' }),
      toolFinished('t1', '', { task: { id: '1', subject: 'Leave draft' } }),
      toolStarted('t2', 'TaskCreate', { subject: 'Merge', description: '' }),
      toolFinished('t2', '', { task: { id: '2', subject: 'Merge' } }),
      toolStarted('t3', 'TaskUpdate', { taskId: '1', addBlocks: ['2'] }),
      toolFinished('t3', ''),
      toolStarted('t4', 'TaskUpdate', { taskId: '1', status: 'completed' }),
      toolFinished('t4', ''),
    ]);
    expect(readyTaskIds(state.tasks)).toEqual(['2']);
  });

  it('a failed task update changes nothing', () => {
    const state = transcriptAfter([
      toolStarted('t1', 'TaskCreate', { subject: 'Merge', description: '' }),
      toolFinished('t1', '', { task: { id: '1', subject: 'Merge' } }),
      toolStarted('t2', 'TaskUpdate', { taskId: '1', status: 'completed' }),
      toolFinished('t2', 'not found', null, true),
    ]);
    expect(state.tasks[0]?.status).toBe('pending');
  });

  it('a todo list replaces the previous list', () => {
    const state = transcriptAfter([
      toolStarted('t1', 'TodoWrite', {
        todos: [{ content: 'A', status: 'pending', activeForm: 'Doing A' }],
      }),
      toolFinished('t1', ''),
      toolStarted('t2', 'TodoWrite', {
        todos: [
          { content: 'A', status: 'completed', activeForm: 'Doing A' },
          { content: 'B', status: 'in_progress', activeForm: 'Doing B' },
        ],
      }),
      toolFinished('t2', ''),
    ]);
    expect(state.tasks.map((task) => [task.subject, task.status])).toEqual([
      ['A', 'completed'],
      ['B', 'in_progress'],
    ]);
  });

  it('a published page becomes a deliverable', () => {
    const state = transcriptAfter([
      toolStarted('t1', 'Artifact', { file_path: 'report.html' }),
      toolFinished('t1', 'published', {
        url: 'https://example.test/artifact/1',
        title: 'Delivery report',
      }),
    ]);
    expect(state.deliverables).toMatchObject([
      { kind: 'page', title: 'Delivery report', url: 'https://example.test/artifact/1' },
    ]);
  });

  it('an opened review becomes a deliverable', () => {
    const state = transcriptAfter([
      toolStarted('t1', 'Bash', { command: 'gh pr create --base develop --fill' }),
      toolFinished('t1', 'Creating pull request\nhttps://github.com/acme/shop/pull/12\n'),
    ]);
    expect(state.deliverables).toMatchObject([
      { kind: 'review', url: 'https://github.com/acme/shop/pull/12' },
    ]);
  });

  it('a review url printed by another command is not a deliverable', () => {
    const state = transcriptAfter([
      toolStarted('t1', 'Bash', { command: 'gh pr view 12' }),
      toolFinished('t1', 'https://github.com/acme/shop/pull/12'),
    ]);
    expect(state.deliverables).toEqual([]);
  });

  it('a delivery is also an item of the conversation, right where it happened', () => {
    const state = transcriptAfter([
      toolStarted('t1', 'Artifact', { file_path: 'report.html' }),
      toolFinished('t1', 'published', { url: 'https://example.test/artifact/1', title: 'Report' }),
      toolStarted('t2', 'Bash', { command: 'ls' }),
    ]);
    expect(state.items.map((item) => item.kind)).toEqual(['tool', 'deliverable', 'tool']);
    expect(state.items[1]).toMatchObject({
      kind: 'deliverable',
      isUpdate: false,
      deliverable: { kind: 'page', title: 'Report', url: 'https://example.test/artifact/1' },
    });
    expect(state.toolIndex.t2).toBe(2);
  });

  it('the same page published again adds an update to the conversation and no second entry', () => {
    const published = { url: 'https://example.test/artifact/1', title: 'Report' };
    const state = transcriptAfter([
      toolStarted('t1', 'Artifact', { file_path: 'report.html' }),
      toolFinished('t1', 'published', published),
      toolStarted('t2', 'Artifact', { file_path: 'report.html' }),
      toolFinished('t2', 'published', { ...published, title: 'Report, second cut' }),
    ]);
    expect(state.deliverables).toHaveLength(1);
    expect(state.deliverables[0]).toMatchObject({ title: 'Report, second cut' });
    const cards = state.items.flatMap((item) => (item.kind === 'deliverable' ? [item] : []));
    expect(cards.map((card) => card.isUpdate)).toEqual([false, true]);
  });

  it('a file the agent hands over is delivered with the address the panel serves it at', () => {
    const state = transcriptAfter([
      toolStarted('t1', 'mcp__crowd-control__deliver', { title: 'Sheet', path: 'out/sheet.xlsx' }),
      toolFinished('t1', 'Handed over.'),
    ]);
    expect(state.deliverables).toMatchObject([
      { kind: 'file', title: 'Sheet', path: 'out/sheet.xlsx', url: '/api/deliverables/t1' },
    ]);
  });

  it('what a subagent delivers shows in the conversation of the session, not inside its block', () => {
    const state = transcriptAfter([
      {
        type: 'tool.started',
        payload: {
          sessionId: 's1',
          toolUseId: 't1',
          agentToolUseId: 'agent-call',
          name: 'mcp__crowd-control__deliver',
          input: { title: 'Audit', path: 'out/audit.md' },
        },
      },
      toolFinished('t1', 'Handed over.'),
    ]);
    const card = state.items.find((item) => item.kind === 'deliverable');
    expect(card && 'agentToolUseId' in card).toBe(false);
    expect(card).toMatchObject({ deliverable: { byMainAgent: false } });
  });

  it('a hand over the panel refused delivers nothing', () => {
    const state = transcriptAfter([
      toolStarted('t1', 'mcp__crowd-control__deliver', { title: 'Sheet', path: 'missing.xlsx' }),
      toolFinished('t1', 'There is no file at missing.xlsx.', null, true),
    ]);
    expect(state.deliverables).toEqual([]);
    expect(state.items.map((item) => item.kind)).toEqual(['tool']);
  });

  it('a subagent is found by the tool call that spawned it', () => {
    const state = transcriptAfter([
      toolStarted('t1', 'Agent', { description: 'review', prompt: '...' }),
      {
        type: 'agent.spawned',
        payload: {
          sessionId: 's1',
          agentId: 'ag1',
          toolUseId: 't1',
          parentAgentId: null,
          name: null,
          description: 'review',
          agentType: 'code-review',
          taskType: 'local_agent',
          requestedModel: null,
          requestedEffort: null,
          background: true,
        },
      },
      {
        type: 'agent.finished',
        payload: { sessionId: 's1', agentId: 'ag1', status: 'completed', summary: 'Approved' },
      },
    ]);
    expect(agentOfToolUse(state, 't1')).toMatchObject({
      id: 'ag1',
      status: 'completed',
      summary: 'Approved',
    });
  });
});

describe('identity of every agent', () => {
  function spawned(
    agentId: string,
    extra: Partial<EventPayload<'agent.spawned'>> = {},
  ): DomainEvent {
    return {
      type: 'agent.spawned',
      payload: {
        sessionId: 's1',
        agentId,
        toolUseId: `call-${agentId}`,
        parentAgentId: null,
        name: null,
        description: 'review',
        agentType: 'code-review',
        taskType: 'local_agent',
        requestedModel: null,
        requestedEffort: null,
        background: true,
        ...extra,
      },
    };
  }

  const initialized: DomainEvent = {
    type: 'session.initialized',
    payload: {
      sessionId: 's1',
      claudeSessionId: 'c1',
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

  it('an agent without a given name is labelled by its type and order', () => {
    const state = transcriptAfter([spawned('a1'), spawned('a2')]);
    expect(agentsInOrder(state).map(agentLabel)).toEqual(['code-review 1', 'code-review 2']);
  });

  it('the name the orchestrator gave wins over the type', () => {
    const state = transcriptAfter([spawned('a1', { name: 'front-reviewer' })]);
    expect(identityOf(state, 'a1').name).toBe('front-reviewer');
  });

  it('a subagent inherits the session effort until its own is known', () => {
    const state = transcriptAfter([initialized, spawned('a1')]);
    expect(state.agents.a1).toMatchObject({ effort: 'high', effortObserved: false });
  });

  it('the effort asked for a subagent wins over the session effort', () => {
    const state = transcriptAfter([initialized, spawned('a1', { requestedEffort: 'low' })]);
    expect(state.agents.a1?.effort).toBe('low');
  });

  it('the model and effort seen on the subagent replace what was asked', () => {
    const state = transcriptAfter([
      initialized,
      spawned('a1', { requestedModel: 'sonnet' }),
      {
        type: 'agent.observed',
        payload: {
          sessionId: 's1',
          agentId: null,
          agentToolUseId: 'call-a1',
          model: 'model-sub-5',
          effort: null,
        },
      },
      {
        type: 'agent.observed',
        payload: {
          sessionId: 's1',
          agentId: 'a1',
          agentToolUseId: null,
          model: null,
          effort: 'medium',
        },
      },
    ]);
    expect(state.agents.a1).toMatchObject({
      model: 'model-sub-5',
      modelObserved: true,
      effort: 'medium',
      effortObserved: true,
    });
  });

  const capabilities: DomainEvent = {
    type: 'session.capabilities',
    payload: {
      sessionId: 's1',
      models: [],
      agentTypes: [
        { name: 'code-review', description: 'Reviews a diff', model: 'model-of-the-type' },
        { name: 'explorer', description: 'Searches', model: 'inherit' },
      ],
    },
  };

  function observed(
    agentId: string | null,
    seen: Partial<EventPayload<'agent.observed'>>,
  ): DomainEvent {
    return {
      type: 'agent.observed',
      payload: {
        sessionId: 's1',
        agentId,
        agentToolUseId: null,
        model: null,
        effort: null,
        ...seen,
      },
    };
  }

  it('a subagent without a model asked for gets the model its type declares', () => {
    const state = transcriptAfter([initialized, capabilities, spawned('a1')]);
    expect(state.agents.a1).toMatchObject({ model: 'model-of-the-type', modelObserved: false });
  });

  it('a type that inherits, or declares nothing, gets the model of the session', () => {
    const state = transcriptAfter([
      initialized,
      capabilities,
      spawned('a1', { agentType: 'explorer' }),
      spawned('a2', { agentType: 'unknown-type' }),
    ]);
    expect(state.agents.a1?.model).toBe('model-main');
    expect(state.agents.a2?.model).toBe('model-main');
  });

  it('the model asked for wins over the model of the type', () => {
    const state = transcriptAfter([
      initialized,
      capabilities,
      spawned('a1', { requestedModel: 'asked' }),
    ]);
    expect(state.agents.a1?.model).toBe('asked');
  });

  it('an agent launched by another agent inherits from the one that launched it', () => {
    const state = transcriptAfter([
      initialized,
      spawned('lead', { requestedModel: 'lead-model', requestedEffort: 'max' }),
      spawned('helper', { parentAgentId: 'lead', agentType: 'explorer' }),
    ]);
    expect(state.agents.helper).toMatchObject({ model: 'lead-model', effort: 'max' });
  });

  const modelsWithAndWithoutEffort: DomainEvent = {
    type: 'session.capabilities',
    payload: {
      sessionId: 's1',
      models: [
        { value: 'opus', displayName: 'Opus', description: '', effortLevels: ['low', 'high'] },
        { value: 'haiku', displayName: 'Haiku', description: '', effortLevels: [] },
      ],
      agentTypes: [],
    },
  };

  it('a model that takes no effort does not inherit the effort of the session', () => {
    const state = transcriptAfter([
      initialized,
      modelsWithAndWithoutEffort,
      spawned('a1', { requestedModel: 'haiku' }),
      spawned('a2', { requestedModel: 'opus' }),
    ]);
    expect(state.agents.a1?.effort).toBeNull();
    expect(state.agents.a2?.effort).toBe('high');
  });

  it('the inherited effort is dropped when the models arrive after the agent was launched', () => {
    const state = transcriptAfter([
      initialized,
      spawned('a1', { requestedModel: 'haiku' }),
      modelsWithAndWithoutEffort,
    ]);
    expect(state.agents.a1?.effort).toBeNull();
  });

  it('an effort the engine really applied stays, whatever the model list says', () => {
    const state = transcriptAfter([
      initialized,
      spawned('a1', { requestedModel: 'haiku' }),
      observed('a1', { effort: 'low' }),
      modelsWithAndWithoutEffort,
    ]);
    expect(state.agents.a1).toMatchObject({ effort: 'low', effortObserved: true });
  });

  it('what the session learns later fills the agents still waiting for it', () => {
    const state = transcriptAfter([
      spawned('a1', { agentType: null }),
      observed(null, { model: 'model-late', effort: 'xhigh' }),
    ]);
    expect(state.agents.a1).toMatchObject({
      model: 'model-late',
      modelObserved: false,
      effort: 'xhigh',
      effortObserved: false,
    });
  });

  it('what the session learns later never replaces what an agent already has', () => {
    const state = transcriptAfter([
      initialized,
      spawned('a1', { requestedModel: 'asked', requestedEffort: 'low' }),
      observed(null, { model: 'model-switched', effort: 'max' }),
    ]);
    expect(state.agents.a1).toMatchObject({ model: 'asked', effort: 'low' });
  });

  it('an agent launched without a type gets the type the engine resolved', () => {
    const state = transcriptAfter([
      initialized,
      spawned('a1', { agentType: 'general-purpose' }),
      spawned('a2', { agentType: null }),
      observed('a2', { effort: 'high', agentType: 'general-purpose' }),
    ]);
    expect(state.agents.a2).toMatchObject({ agentType: 'general-purpose', typeOrdinal: 2 });
    expect(agentsInOrder(state).map(agentLabel)).toEqual([
      'general-purpose 1',
      'general-purpose 2',
    ]);
  });

  it('the type asked for is never replaced by an observation', () => {
    const state = transcriptAfter([
      initialized,
      spawned('a1'),
      observed('a1', { effort: 'high', agentType: 'other' }),
    ]);
    expect(state.agents.a1?.agentType).toBe('code-review');
  });

  it('an observation without agent belongs to the project agent', () => {
    const state = transcriptAfter([
      initialized,
      {
        type: 'agent.observed',
        payload: {
          sessionId: 's1',
          agentId: null,
          agentToolUseId: null,
          model: 'model-switched',
          effort: 'xhigh',
        },
      },
    ]);
    expect(identityOf(state, null)).toEqual({
      agentId: null,
      name: null,
      agentType: null,
      model: 'model-switched',
      effort: 'xhigh',
    });
  });
});

describe('notices from the engine', () => {
  it('a model fallback is shown in the conversation with its level', () => {
    const state = transcriptAfter([
      {
        type: 'session.notice',
        payload: { sessionId: 's1', code: 'model_fallback', level: 'warning', text: 'a → b' },
      },
    ]);
    expect(state.items).toMatchObject([
      { kind: 'notice', code: 'model_fallback', level: 'warning', detail: 'a → b' },
    ]);
  });

  it('a compaction is an informative notice and a session failure is an error', () => {
    const state = transcriptAfter([
      { type: 'session.context_compacted', payload: { sessionId: 's1', trigger: 'auto' } },
      { type: 'session.failed', payload: { sessionId: 's1', message: 'engine exited' } },
    ]);
    expect(state.items.map((item) => item.kind === 'notice' && [item.code, item.level])).toEqual([
      ['compacted', 'info'],
      ['failed', 'error'],
    ]);
  });
});

describe('what the engine offers', () => {
  it('the models and the agent types of a session are kept for the selectors', () => {
    const state = transcriptAfter([
      {
        type: 'session.capabilities',
        payload: {
          sessionId: 's1',
          models: [
            {
              value: 'opus',
              displayName: 'Opus',
              description: 'Deep work',
              effortLevels: ['low', 'high'],
            },
          ],
          agentTypes: [{ name: 'code-review', description: 'Reviews a diff', model: 'sonnet' }],
        },
      },
    ]);
    expect(state.models.map((model) => model.value)).toEqual(['opus']);
    expect(state.agentTypes).toEqual([
      { name: 'code-review', description: 'Reviews a diff', model: 'sonnet' },
    ]);
  });
});

describe('instructions a session loaded', () => {
  it('each file is listed once, with where it comes from', () => {
    const loaded = (path: string): DomainEvent => ({
      type: 'session.instructions_loaded',
      payload: {
        sessionId: 's1',
        instruction: { path, scope: 'project', reason: 'session_start' },
      },
    });
    const state = transcriptAfter([
      loaded('/repo/CLAUDE.md'),
      loaded('/repo/CLAUDE.md'),
      loaded('/repo/CLAUDE.local.md'),
    ]);
    expect(state.instructions.map((instruction) => instruction.path)).toEqual([
      '/repo/CLAUDE.md',
      '/repo/CLAUDE.local.md',
    ]);
  });
});

describe('a tracked shell command in an older log', () => {
  it('is not an agent, even when the log recorded it as one', () => {
    const state = transcriptAfter([
      {
        type: 'agent.spawned',
        payload: {
          sessionId: 's1',
          agentId: 'shell-1',
          toolUseId: 'tool-1',
          parentAgentId: null,
          name: null,
          description: 'Search the board',
          agentType: null,
          taskType: 'local_bash',
          requestedModel: null,
          requestedEffort: null,
          background: false,
        },
      },
      {
        type: 'agent.finished',
        payload: { sessionId: 's1', agentId: 'shell-1', status: 'completed', summary: '' },
      },
    ]);
    expect(state.agents).toEqual({});
  });
});

describe('a session that moved to another account', () => {
  function moved(previousAccountId: string | null): DomainEvent {
    return {
      type: 'session.account_changed',
      payload: {
        sessionId: 's1',
        accountId: 'personal',
        previousAccountId,
        reason: previousAccountId === null ? 'started' : 'limit_reached',
        limitType: previousAccountId === null ? null : 'five_hour',
        resetsAt: null,
      },
    };
  }

  it('the conversation says which account took over and why', () => {
    const state = transcriptAfter([moved('default')]);
    expect(state.items).toMatchObject([
      {
        kind: 'notice',
        code: 'account_changed',
        detail: 'personal',
        accountChange: {
          accountId: 'personal',
          previousAccountId: 'default',
          reason: 'limit_reached',
          limitType: 'five_hour',
        },
      },
    ]);
  });

  it('the account a session starts on is not news', () => {
    expect(transcriptAfter([moved(null)]).items).toEqual([]);
  });
});

describe('work left running in the background', () => {
  const started: DomainEvent = {
    type: 'background.started',
    payload: {
      sessionId: 's1',
      taskId: 'w1',
      toolUseId: 'tool-1',
      description: 'Watch my open reviews',
      taskType: 'local_bash',
    },
  };
  const finished: DomainEvent = {
    type: 'background.finished',
    payload: { sessionId: 's1', taskId: 'w1', status: 'completed', summary: 'a thread was opened' },
  };

  it('is listed as running, and then with how it ended', () => {
    expect(transcriptAfter([started]).background.w1).toMatchObject({
      description: 'Watch my open reviews',
      status: 'running',
      finishedAt: null,
    });
    expect(transcriptAfter([started, finished]).background.w1).toMatchObject({
      status: 'completed',
      summary: 'a thread was opened',
    });
  });

  it('an end without a start changes nothing', () => {
    expect(transcriptAfter([finished]).background).toEqual({});
  });
});

describe('background work that stopped because the process ended', () => {
  const tool: DomainEvent = {
    type: 'tool.started',
    payload: {
      sessionId: 's1',
      toolUseId: 'tool-1',
      agentToolUseId: null,
      name: 'Bash',
      input: { command: 'python3 watch_reviews.py', run_in_background: true },
    },
  };
  const started: DomainEvent = {
    type: 'background.started',
    payload: {
      sessionId: 's1',
      taskId: 'w1',
      toolUseId: 'tool-1',
      description: 'Watch my open reviews',
      taskType: 'local_bash',
    },
  };
  function ended(processEnded: boolean): DomainEvent {
    return {
      type: 'background.finished',
      payload: { sessionId: 's1', taskId: 'w1', status: 'stopped', summary: '', processEnded },
    };
  }

  it('is handed back to the agent with its description and its command', () => {
    expect(workToRelaunch(transcriptAfter([tool, started, ended(true)]))).toEqual([
      { description: 'Watch my open reviews', command: 'python3 watch_reviews.py' },
    ]);
  });

  it('work that ended on its own, or that the agent stopped, is not handed back', () => {
    expect(workToRelaunch(transcriptAfter([tool, started, ended(false)]))).toEqual([]);
    expect(workToRelaunch(transcriptAfter([tool, started]))).toEqual([]);
  });

  it('once the session reopened, the same work is not handed back a second time', () => {
    const reopened: DomainEvent = { type: 'session.reopened', payload: { sessionId: 's1' } };
    expect(workToRelaunch(transcriptAfter([tool, started, ended(true), reopened]))).toEqual([]);
  });

  it('work whose tool call the panel never saw is handed back without a command', () => {
    expect(workToRelaunch(transcriptAfter([started, ended(true)]))).toEqual([
      { description: 'Watch my open reviews', command: null },
    ]);
  });
});

describe('the report an agent hands back', () => {
  const POINTER = "This agent's report was delivered to you as a message. Read it there.";

  function spawned(agentId: string): DomainEvent {
    return {
      type: 'agent.spawned',
      payload: {
        sessionId: 's1',
        agentId,
        toolUseId: `call-${agentId}`,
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
  }

  function handback(agentId: string, message: unknown): DomainEvent {
    return {
      type: 'tool.started',
      payload: {
        sessionId: 's1',
        toolUseId: `handback-${agentId}`,
        agentToolUseId: `call-${agentId}`,
        name: 'SubagentHandback',
        input: { message },
      },
    };
  }

  function finished(agentId: string, summary: string): DomainEvent {
    return {
      type: 'agent.finished',
      payload: { sessionId: 's1', agentId, status: 'completed', summary },
    };
  }

  function progress(agentId: string, lastToolName: string | null): DomainEvent {
    return {
      type: 'agent.progress',
      payload: {
        sessionId: 's1',
        agentId,
        totalTokens: 10,
        toolUses: 2,
        durationMs: 5,
        lastToolName,
        summary: null,
      },
    };
  }

  it('is kept on the agent, and the call stays in the conversation', () => {
    const state = transcriptAfter([spawned('a1'), handback('a1', '# Verdict: approved')]);
    expect(state.agents.a1?.report).toBe('# Verdict: approved');
    expect(state.toolIndex['handback-a1']).toBe(0);
  });

  it('the pointer the engine writes when the agent ends does not become its summary', () => {
    const state = transcriptAfter([
      spawned('a1'),
      handback('a1', '# Verdict: approved'),
      finished('a1', ''),
      finished('a1', POINTER),
    ]);
    expect(state.agents.a1).toMatchObject({
      status: 'completed',
      report: '# Verdict: approved',
      summary: null,
    });
  });

  it('an agent that handed nothing back keeps the summary the engine gave', () => {
    const state = transcriptAfter([spawned('a1'), finished('a1', 'Found two defects.')]);
    expect(state.agents.a1).toMatchObject({ report: null, summary: 'Found two defects.' });
  });

  it('an empty or malformed hand back is not a report', () => {
    const state = transcriptAfter([
      spawned('a1'),
      handback('a1', '   '),
      spawned('a2'),
      handback('a2', { text: 'x' }),
    ]);
    expect(state.agents.a1?.report).toBeNull();
    expect(state.agents.a2?.report).toBeNull();
  });

  it('handing back is not the last tool the agent worked with', () => {
    const state = transcriptAfter([
      spawned('a1'),
      progress('a1', 'Bash'),
      progress('a1', 'SubagentHandback'),
    ]);
    expect(state.agents.a1?.lastToolName).toBe('Bash');
  });
});

describe('the agents of a session, for a list', () => {
  function spawnedAt(agentId: string): DomainEvent {
    return {
      type: 'agent.spawned',
      payload: {
        sessionId: 's1',
        agentId,
        toolUseId: `call-${agentId}`,
        parentAgentId: null,
        name: agentId,
        description: 'work',
        agentType: 'general-purpose',
        taskType: 'local_agent',
        requestedModel: null,
        requestedEffort: null,
        background: true,
      },
    };
  }

  function finished(agentId: string): DomainEvent {
    return {
      type: 'agent.finished',
      payload: { sessionId: 's1', agentId, status: 'completed', summary: '' },
    };
  }

  it('the ones still running come first, then the ones that ended, latest first', () => {
    const state = transcriptAfter([
      spawnedAt('first'),
      spawnedAt('second'),
      spawnedAt('third'),
      spawnedAt('fourth'),
      finished('second'),
      finished('first'),
    ]);
    expect(agentsRunningFirst(state).map((agent) => agent.id)).toEqual([
      'third',
      'fourth',
      'first',
      'second',
    ]);
    expect(agentsInOrder(state).map((agent) => agent.id)).toEqual([
      'first',
      'second',
      'third',
      'fourth',
    ]);
  });
});

describe('a loop that finished in the session', () => {
  function finished(parts: { reportUrl?: string | null; endedAt?: string } = {}): DomainEvent {
    return {
      type: 'loop.finished',
      payload: {
        sessionId: 's1',
        loop: {
          projectId: 'p1',
          scope: 'epic-9',
          title: 'Supplier registry',
          reportUrl: parts.reportUrl ?? null,
          counts: { done: 12, open: 0, inProgress: 0, blocked: 0, dropped: 1 },
          startedAt: '2026-11-20T10:00:00Z',
          endedAt: parts.endedAt ?? '2026-11-21T18:00:00Z',
        },
      },
    };
  }

  it('is an item of the conversation, with what the loop closed with', () => {
    const state = transcriptAfter([finished({ reportUrl: 'https://pages.test/report' })]);
    expect(state.items).toMatchObject([
      {
        kind: 'loop_finished',
        loop: {
          scope: 'epic-9',
          title: 'Supplier registry',
          reportUrl: 'https://pages.test/report',
          counts: { done: 12, dropped: 1 },
        },
      },
    ]);
  });

  it('the report that arrives after the loop closed fills the same card', () => {
    const state = transcriptAfter([
      finished(),
      finished({ reportUrl: 'https://pages.test/report' }),
    ]);
    const cards = state.items.filter((item) => item.kind === 'loop_finished');
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ loop: { reportUrl: 'https://pages.test/report' } });
  });

  it('a loop reopened and finished again is another card', () => {
    const state = transcriptAfter([finished(), finished({ endedAt: '2026-11-25T09:00:00Z' })]);
    expect(state.items.filter((item) => item.kind === 'loop_finished')).toHaveLength(2);
  });
});
