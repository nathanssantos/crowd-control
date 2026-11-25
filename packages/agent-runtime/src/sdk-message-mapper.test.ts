import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { describe, expect, it } from 'vitest';
import { createSdkMessageMapper, MAX_TOOL_OUTPUT_CHARS } from './sdk-message-mapper.ts';

const SESSION = 's1';
const UUID = '00000000-0000-4000-8000-000000000001';

function sdk(message: Record<string, unknown>): SDKMessage {
  return { uuid: UUID, session_id: 'claude-1', ...message } as unknown as SDKMessage;
}

function assistant(content: unknown[], parentToolUseId: string | null = null): SDKMessage {
  return sdk({
    type: 'assistant',
    parent_tool_use_id: parentToolUseId,
    message: { role: 'assistant', content },
  });
}

interface ToolResultExtras {
  block?: Record<string, unknown>;
  message?: Record<string, unknown>;
}

function toolResult(
  toolUseId: string,
  content: unknown,
  extras: ToolResultExtras = {},
): SDKMessage {
  return sdk({
    type: 'user',
    parent_tool_use_id: null,
    message: {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: toolUseId, content, ...extras.block }],
    },
    ...extras.message,
  });
}

describe('sdk message mapper', () => {
  it('a text block and a tool call of one message become two events in order', () => {
    const events = createSdkMessageMapper(SESSION).map(
      assistant([
        { type: 'text', text: 'Checking the review.' },
        { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'gh pr view 12' } },
      ]),
    );
    expect(events.map((event) => event.type)).toEqual(['message.assistant', 'tool.started']);
    expect(events[1]).toMatchObject({
      payload: { toolUseId: 't1', name: 'Bash', agentToolUseId: null },
    });
  });

  it('a message from a subagent carries the tool call that spawned it', () => {
    const [event] = createSdkMessageMapper(SESSION).map(
      assistant([{ type: 'text', text: 'Reviewing.' }], 'agent-call'),
    );
    expect(event).toMatchObject({
      type: 'message.assistant',
      payload: { agentToolUseId: 'agent-call' },
    });
  });

  it('blank text produces no event', () => {
    expect(
      createSdkMessageMapper(SESSION).map(assistant([{ type: 'text', text: '  \n' }])),
    ).toEqual([]);
  });

  it('a tool result finishes the tool with its text', () => {
    const mapper = createSdkMessageMapper(SESSION);
    mapper.map(assistant([{ type: 'tool_use', id: 't1', name: 'Bash', input: {} }]));
    const [event] = mapper.map(toolResult('t1', [{ type: 'text', text: 'draft: true' }]));
    expect(event).toEqual({
      type: 'tool.finished',
      payload: {
        sessionId: SESSION,
        toolUseId: 't1',
        isError: false,
        output: 'draft: true',
        truncated: false,
        structured: null,
      },
    });
  });

  it('an error result marks the tool as failed', () => {
    const mapper = createSdkMessageMapper(SESSION);
    mapper.map(assistant([{ type: 'tool_use', id: 't1', name: 'Bash', input: {} }]));
    const [event] = mapper.map(toolResult('t1', 'exit 1', { block: { is_error: true } }));
    expect(event).toMatchObject({ payload: { isError: true, output: 'exit 1' } });
  });

  it('a long tool output is cut and flagged', () => {
    const mapper = createSdkMessageMapper(SESSION);
    mapper.map(assistant([{ type: 'tool_use', id: 't1', name: 'Bash', input: {} }]));
    const [event] = mapper.map(toolResult('t1', 'x'.repeat(MAX_TOOL_OUTPUT_CHARS + 1)));
    expect(event).toMatchObject({ payload: { truncated: true } });
    expect(event?.type === 'tool.finished' && event.payload.output).toHaveLength(
      MAX_TOOL_OUTPUT_CHARS,
    );
  });

  it('the structured result is kept for a task tool', () => {
    const mapper = createSdkMessageMapper(SESSION);
    mapper.map(
      assistant([{ type: 'tool_use', id: 't1', name: 'TaskCreate', input: { subject: 'Merge' } }]),
    );
    const [event] = mapper.map(
      toolResult('t1', 'created', {
        message: { tool_use_result: { task: { id: '3', subject: 'Merge' } } },
      }),
    );
    expect(event).toMatchObject({
      payload: { structured: { task: { id: '3', subject: 'Merge' } } },
    });
  });

  it('the structured result of a file read is not kept', () => {
    const mapper = createSdkMessageMapper(SESSION);
    mapper.map(
      assistant([{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: 'a.ts' } }]),
    );
    const [event] = mapper.map(
      toolResult('t1', 'content', {
        message: { tool_use_result: { file: { content: 'secret' } } },
      }),
    );
    expect(event).toMatchObject({ payload: { structured: null } });
  });

  it('a replayed user message produces no event', () => {
    const replay = sdk({
      type: 'user',
      isReplay: true,
      parent_tool_use_id: null,
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 't1', content: 'old' }],
      },
    });
    expect(createSdkMessageMapper(SESSION).map(replay)).toEqual([]);
  });

  it('the requires_action state means the session waits for the person', () => {
    const [event] = createSdkMessageMapper(SESSION).map(
      sdk({ type: 'system', subtype: 'session_state_changed', state: 'requires_action' }),
    );
    expect(event).toEqual({
      type: 'session.state_changed',
      payload: { sessionId: SESSION, state: 'waiting' },
    });
  });

  it('a started task becomes a subagent linked to its tool call and parent', () => {
    const [event] = createSdkMessageMapper(SESSION).map(
      sdk({
        type: 'system',
        subtype: 'task_started',
        task_id: 'task-2',
        tool_use_id: 't9',
        parent_task_id: 'task-1',
        description: 'Review the diff',
        subagent_type: 'code-review',
        task_type: 'local_agent',
        is_backgrounded: true,
      }),
    );
    expect(event).toEqual({
      type: 'agent.spawned',
      payload: {
        sessionId: SESSION,
        agentId: 'task-2',
        toolUseId: 't9',
        parentAgentId: 'task-1',
        name: null,
        description: 'Review the diff',
        agentType: 'code-review',
        taskType: 'local_agent',
        requestedModel: null,
        requestedEffort: null,
        background: true,
      },
    });
  });

  it('a shell command the engine tracks as a task is not a subagent', () => {
    const mapper = createSdkMessageMapper(SESSION);
    const started = mapper.map(
      sdk({
        type: 'system',
        subtype: 'task_started',
        task_id: 'task-bash',
        tool_use_id: 't5',
        description: 'Merge the review and confirm by content',
        task_type: 'local_bash',
      }),
    );
    const finished = mapper.map(
      sdk({
        type: 'system',
        subtype: 'task_notification',
        task_id: 'task-bash',
        status: 'completed',
        output_file: '',
        summary: '',
      }),
    );
    const updated = mapper.map(
      sdk({
        type: 'system',
        subtype: 'task_updated',
        task_id: 'task-bash',
        patch: { status: 'completed' },
      }),
    );
    expect([...started, ...finished, ...updated]).toEqual([]);
  });

  it('the progress and the end of a subagent are reported only for tasks that started as one', () => {
    const mapper = createSdkMessageMapper(SESSION);
    const orphan = mapper.map(
      sdk({
        type: 'system',
        subtype: 'task_progress',
        task_id: 'never-started',
        description: '',
        usage: { total_tokens: 1, tool_uses: 1, duration_ms: 1 },
      }),
    );
    expect(orphan).toEqual([]);
  });

  it('an ambient task is not shown as a subagent', () => {
    const events = createSdkMessageMapper(SESSION).map(
      sdk({
        type: 'system',
        subtype: 'task_started',
        task_id: 'task-3',
        description: 'housekeeping',
        ambient: true,
      }),
    );
    expect(events).toEqual([]);
  });

  it('a killed task finishes the subagent as stopped', () => {
    const mapper = createSdkMessageMapper(SESSION);
    mapper.map(
      sdk({
        type: 'system',
        subtype: 'task_started',
        task_id: 'task-2',
        description: 'Review the diff',
        task_type: 'local_agent',
      }),
    );
    const [event] = mapper.map(
      sdk({
        type: 'system',
        subtype: 'task_updated',
        task_id: 'task-2',
        patch: { status: 'killed' },
      }),
    );
    expect(event).toMatchObject({
      type: 'agent.finished',
      payload: { agentId: 'task-2', status: 'stopped' },
    });
  });

  it('a task update that is not terminal produces no event', () => {
    const events = createSdkMessageMapper(SESSION).map(
      sdk({
        type: 'system',
        subtype: 'task_updated',
        task_id: 'task-2',
        patch: { status: 'running' },
      }),
    );
    expect(events).toEqual([]);
  });

  it('a failed turn reports its errors as the result', () => {
    const [event] = createSdkMessageMapper(SESSION).map(
      sdk({
        type: 'result',
        subtype: 'error_during_execution',
        is_error: true,
        errors: ['interrupted', 'by the person'],
        total_cost_usd: 0.5,
        duration_ms: 1200,
        num_turns: 3,
        usage: { input_tokens: 10, output_tokens: 20 },
      }),
    );
    expect(event).toMatchObject({
      type: 'turn.finished',
      payload: {
        outcome: 'error_during_execution',
        isError: true,
        result: 'interrupted\nby the person',
        costUsd: 0.5,
      },
    });
  });

  it('a finished turn says which messages of the person it answered', () => {
    const [event] = createSdkMessageMapper(SESSION).map(
      sdk({
        type: 'result',
        subtype: 'success',
        is_error: false,
        result: 'done',
        total_cost_usd: 0.1,
        duration_ms: 10,
        num_turns: 1,
        usage: { input_tokens: 1, output_tokens: 1 },
        user_message_uuids: ['message-1', 'message-2'],
      }),
    );
    expect(event).toMatchObject({ payload: { answeredMessageIds: ['message-1', 'message-2'] } });
  });

  it('a rate limit reset given in seconds becomes an iso time', () => {
    const [event] = createSdkMessageMapper(SESSION).map(
      sdk({
        type: 'rate_limit_event',
        rate_limit_info: { status: 'allowed_warning', resetsAt: 1_795_608_000 },
      }),
    );
    expect(event).toMatchObject({
      type: 'usage.rate_limited',
      payload: {
        status: 'allowed_warning',
        resetsAt: new Date(1_795_608_000 * 1000).toISOString(),
      },
    });
  });

  it('a rate limit reading carries which limit it is, how much is used and whether extra usage is on', () => {
    const [event] = createSdkMessageMapper(SESSION).map(
      sdk({
        type: 'rate_limit_event',
        rate_limit_info: {
          status: 'rejected',
          rateLimitType: 'seven_day',
          utilization: 1,
          isUsingOverage: true,
        },
      }),
    );
    expect(event).toMatchObject({
      payload: { status: 'rejected', limitType: 'seven_day', utilization: 1, usingOverage: true },
    });
  });

  it('a rate limit reading without those details leaves them empty', () => {
    const [event] = createSdkMessageMapper(SESSION).map(
      sdk({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed' } }),
    );
    expect(event).toMatchObject({
      payload: { limitType: null, utilization: null, usingOverage: false, resetsAt: null },
    });
  });
});

describe('the cost of a turn', () => {
  function resultWithTotal(total: number): SDKMessage {
    return sdk({
      type: 'result',
      subtype: 'success',
      is_error: false,
      result: 'done',
      total_cost_usd: total,
      duration_ms: 10,
      num_turns: 1,
      usage: { input_tokens: 1, output_tokens: 1 },
    });
  }

  function costs(totals: number[], costSoFarUsd = 0): number[] {
    const mapper = createSdkMessageMapper(SESSION, costSoFarUsd);
    return totals.flatMap((total) =>
      mapper
        .map(resultWithTotal(total))
        .flatMap((event) => (event.type === 'turn.finished' ? [event.payload.costUsd] : [])),
    );
  }

  it('is what that turn added: the engine reports the total of the session so far', () => {
    const [first, second, third] = costs([10.73, 20.2, 20.2]);
    expect(first).toBeCloseTo(10.73);
    expect(second).toBeCloseTo(9.47);
    expect(third).toBe(0);
  });

  it('a reopened conversation whose total carries the earlier turns is not charged for them again', () => {
    const [first, second] = costs([10.73, 20.2], 2.49);
    expect(first).toBeCloseTo(8.24);
    expect(second).toBeCloseTo(9.47);
  });

  it('when the engine starts counting from zero again, the new total is what the turn cost', () => {
    expect(costs([5, 2])).toEqual([5, 2]);
    expect(costs([1.5], 20)).toEqual([1.5]);
  });
});

describe('a turn the engine ended because the usage limit was reached', () => {
  function result(extra: Record<string, unknown>): SDKMessage {
    return sdk({
      type: 'result',
      subtype: 'success',
      is_error: false,
      result: 'done',
      total_cost_usd: 0,
      duration_ms: 10,
      num_turns: 1,
      usage: { input_tokens: 1, output_tokens: 1 },
      ...extra,
    });
  }

  it('is marked when the answer is the limit message of the engine', () => {
    const [event] = createSdkMessageMapper(SESSION).map(
      result({ result: "You've hit your session limit · resets 3pm" }),
    );
    expect(event).toMatchObject({ type: 'turn.finished', payload: { limitReached: true } });
  });

  it('is marked when the limit message comes as an error', () => {
    const [event] = createSdkMessageMapper(SESSION).map(
      result({
        subtype: 'error_during_execution',
        is_error: true,
        errors: ["You're out of usage credits · add funds"],
      }),
    );
    expect(event).toMatchObject({ payload: { limitReached: true, isError: true } });
  });

  it('is not marked for an ordinary answer, even one that talks about limits', () => {
    const [event] = createSdkMessageMapper(SESSION).map(
      result({ result: 'The report says you have hit your budget.' }),
    );
    expect(event?.type === 'turn.finished' && event.payload.limitReached).toBeUndefined();
  });
});

describe('identity of the agents in the stream', () => {
  function assistantFrom(model: string, extra: Record<string, unknown> = {}): SDKMessage {
    return sdk({
      type: 'assistant',
      parent_tool_use_id: null,
      message: { role: 'assistant', model, content: [{ type: 'text', text: 'Working.' }] },
      ...extra,
    });
  }

  it('the model of the project agent is reported the first time it speaks', () => {
    const [first] = createSdkMessageMapper(SESSION).map(assistantFrom('model-main-5'));
    expect(first).toEqual({
      type: 'agent.observed',
      payload: {
        sessionId: SESSION,
        agentId: null,
        agentToolUseId: null,
        model: 'model-main-5',
        effort: null,
      },
    });
  });

  it('the same model is not reported again', () => {
    const mapper = createSdkMessageMapper(SESSION);
    mapper.map(assistantFrom('model-main-5'));
    expect(mapper.map(assistantFrom('model-main-5')).map((event) => event.type)).toEqual([
      'message.assistant',
    ]);
  });

  it('a subagent on another model is reported under its own id', () => {
    const mapper = createSdkMessageMapper(SESSION);
    mapper.map(assistantFrom('model-main-5'));
    const [observed] = mapper.map(
      assistantFrom('model-small-5', { parent_tool_use_id: 'call-1', agent_id: 'task-1' }),
    );
    expect(observed).toMatchObject({
      type: 'agent.observed',
      payload: { agentId: 'task-1', agentToolUseId: 'call-1', model: 'model-small-5' },
    });
  });

  it('a synthetic message does not change the model of an agent', () => {
    const events = createSdkMessageMapper(SESSION).map(assistantFrom('<synthetic>'));
    expect(events.map((event) => event.type)).toEqual(['message.assistant']);
  });

  it('the name, model and effort asked for a subagent travel with its start', () => {
    const mapper = createSdkMessageMapper(SESSION);
    mapper.map(
      assistant([
        {
          type: 'tool_use',
          id: 'call-1',
          name: 'Agent',
          input: {
            description: 'Review',
            prompt: '…',
            name: 'front-reviewer',
            model: 'sonnet',
            effort: 'low',
          },
        },
      ]),
    );
    const [spawned] = mapper.map(
      sdk({
        type: 'system',
        subtype: 'task_started',
        task_id: 'task-1',
        tool_use_id: 'call-1',
        description: 'Review',
      }),
    );
    expect(spawned).toMatchObject({
      type: 'agent.spawned',
      payload: { name: 'front-reviewer', requestedModel: 'sonnet', requestedEffort: 'low' },
    });
  });

  it('the session effort comes with the initialization', () => {
    const [event] = createSdkMessageMapper(SESSION).map(
      sdk({
        type: 'system',
        subtype: 'init',
        claude_code_version: '2.1.332',
        model: 'model-main-5',
        effort: 'high',
        permissionMode: 'default',
        cwd: '/repos/shop',
        apiKeySource: 'oauth',
        skills: [],
        slash_commands: [],
        tools: [],
        mcp_servers: [],
        output_style: 'default',
        plugins: [],
      }),
    );
    expect(event).toMatchObject({ type: 'session.initialized', payload: { effort: 'high' } });
  });
});

describe('notices from the engine', () => {
  it('a switch to another model after a refusal is recorded with both names', () => {
    const [event] = createSdkMessageMapper(SESSION).map(
      sdk({
        type: 'system',
        subtype: 'model_refusal_fallback',
        trigger: 'refusal',
        direction: 'retry',
        original_model: 'model-a',
        fallback_model: 'model-b',
        request_id: null,
        content: '',
      }),
    );
    expect(event).toEqual({
      type: 'session.notice',
      payload: {
        sessionId: SESSION,
        code: 'model_fallback',
        level: 'warning',
        text: 'model-a → model-b',
      },
    });
  });

  it('a failed compaction is recorded as an error with its reason', () => {
    const [event] = createSdkMessageMapper(SESSION).map(
      sdk({
        type: 'system',
        subtype: 'status',
        status: null,
        compact_result: 'failed',
        compact_error: 'no room',
      }),
    );
    expect(event).toMatchObject({
      payload: { code: 'compaction_failed', level: 'error', text: 'no room' },
    });
  });

  it('a compaction that worked needs no notice beyond its boundary', () => {
    const events = createSdkMessageMapper(SESSION).map(
      sdk({ type: 'system', subtype: 'status', status: null, compact_result: 'success' }),
    );
    expect(events).toEqual([]);
  });

  it('recalled memories are recorded by how many they were', () => {
    const [event] = createSdkMessageMapper(SESSION).map(
      sdk({
        type: 'system',
        subtype: 'memory_recall',
        mode: 'select',
        memories: [
          { path: 'a.md', scope: 'personal' },
          { path: 'b.md', scope: 'personal' },
        ],
      }),
    );
    expect(event).toMatchObject({ payload: { code: 'memory_recalled', level: 'info', text: '2' } });
  });

  it('a warning from the engine keeps its level', () => {
    const [event] = createSdkMessageMapper(SESSION).map(
      sdk({
        type: 'system',
        subtype: 'informational',
        level: 'warning',
        content: 'Context is almost full.',
      }),
    );
    expect(event).toMatchObject({
      payload: { code: 'engine_message', level: 'warning', text: 'Context is almost full.' },
    });
  });
});

describe('work a session leaves running in the background', () => {
  function started(extra: Record<string, unknown> = {}): SDKMessage {
    return sdk({
      type: 'system',
      subtype: 'task_started',
      task_id: 'task-1',
      tool_use_id: 'tool-1',
      description: 'Watch my open reviews',
      task_type: 'local_bash',
      is_backgrounded: true,
      ...extra,
    });
  }

  function notified(status: string): SDKMessage {
    return sdk({
      type: 'system',
      subtype: 'task_notification',
      task_id: 'task-1',
      status,
      output_file: '/tmp/out',
      summary: 'a thread was opened',
    });
  }

  it('a shell command sent to the background is reported as background work, not as an agent', () => {
    const mapper = createSdkMessageMapper(SESSION);
    expect(mapper.map(started())).toEqual([
      {
        type: 'background.started',
        payload: {
          sessionId: SESSION,
          taskId: 'task-1',
          toolUseId: 'tool-1',
          description: 'Watch my open reviews',
          taskType: 'local_bash',
        },
      },
    ]);
    expect(mapper.map(notified('completed'))).toEqual([
      {
        type: 'background.finished',
        payload: {
          sessionId: SESSION,
          taskId: 'task-1',
          status: 'completed',
          summary: 'a thread was opened',
        },
      },
    ]);
  });

  it('a command the tool call is still waiting on is not background work', () => {
    const mapper = createSdkMessageMapper(SESSION);
    expect(mapper.map(started({ is_backgrounded: false }))).toEqual([]);
    expect(mapper.map(notified('completed'))).toEqual([]);
  });

  it('a command moved to the background later is reported from that moment', () => {
    const mapper = createSdkMessageMapper(SESSION);
    mapper.map(started({ is_backgrounded: false }));
    const moved = mapper.map(
      sdk({
        type: 'system',
        subtype: 'task_updated',
        task_id: 'task-1',
        patch: { is_backgrounded: true },
      }),
    );
    expect(moved).toMatchObject([{ type: 'background.started', payload: { taskId: 'task-1' } }]);
    const killed = mapper.map(
      sdk({
        type: 'system',
        subtype: 'task_updated',
        task_id: 'task-1',
        patch: { status: 'killed' },
      }),
    );
    expect(killed).toMatchObject([{ type: 'background.finished', payload: { status: 'stopped' } }]);
  });

  it('the end of background work is reported once', () => {
    const mapper = createSdkMessageMapper(SESSION);
    mapper.map(started());
    expect(mapper.map(notified('failed'))).toHaveLength(1);
    expect(mapper.map(notified('failed'))).toEqual([]);
  });

  it('a watcher the engine keeps for itself is not shown', () => {
    const mapper = createSdkMessageMapper(SESSION);
    expect(mapper.map(started({ ambient: true }))).toEqual([]);
  });
});
