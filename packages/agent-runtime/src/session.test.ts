import type { Options, Query, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import type { AttentionResolution, DomainEvent, LiveFrame } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { createClaudeCodeRuntime, type StartQuery } from './claude-code-runtime.ts';
import { InputQueue } from './input-queue.ts';
import type { PermissionRequest, RuntimeSession, StartSessionOptions } from './runtime.ts';

const UUID = '00000000-0000-4000-8000-000000000001';

interface FakeEngine {
  output: InputQueue<SDKMessage>;
  prompt: AsyncIterable<SDKUserMessage> | null;
  options: Options;
  interrupts: number;
  modes: string[];
  models: (string | undefined)[];
  efforts: unknown[];
  closes: number;
  failWith: Error | null;
}

interface Harness {
  engine: FakeEngine;
  session: RuntimeSession;
  events: DomainEvent[];
  capabilities: DomainEvent[];
  frames: LiveFrame[];
  permissionRequests: PermissionRequest[];
  aborted: string[];
  closed: { times: number };
  answer: { next: AttentionResolution };
}

function sdk(message: Record<string, unknown>): SDKMessage {
  return { uuid: UUID, session_id: 'claude-1', ...message } as unknown as SDKMessage;
}

function start(overrides: Partial<StartSessionOptions> = {}): Harness {
  const engine: FakeEngine = {
    output: new InputQueue<SDKMessage>(),
    prompt: null,
    options: {},
    interrupts: 0,
    modes: [],
    models: [],
    efforts: [],
    closes: 0,
    failWith: null,
  };
  const startQuery = ((parameters: {
    prompt: AsyncIterable<SDKUserMessage>;
    options?: Options;
  }) => {
    engine.prompt = parameters.prompt;
    engine.options = parameters.options ?? {};
    const messages = engine.output[Symbol.asyncIterator]();
    return {
      [Symbol.asyncIterator]() {
        return this;
      },
      async next() {
        const result = await messages.next();
        if (result.done && engine.failWith) throw engine.failWith;
        return result;
      },
      interrupt() {
        engine.interrupts += 1;
        return Promise.resolve(undefined);
      },
      setPermissionMode(mode: string) {
        engine.modes.push(mode);
        return Promise.resolve(undefined);
      },
      setModel(model?: string) {
        engine.models.push(model);
        return Promise.resolve();
      },
      applyFlagSettings(settings: { effortLevel?: unknown }) {
        engine.efforts.push(settings.effortLevel);
        return Promise.resolve();
      },
      initializationResult() {
        return Promise.resolve({
          models: [
            {
              value: 'opus',
              displayName: 'Opus',
              description: 'Deep work',
              supportedEffortLevels: ['low', 'high'],
            },
            { value: 'haiku', displayName: 'Haiku', description: 'Quick work' },
          ],
          agents: [{ name: 'code-review', description: 'Reviews a diff', model: 'sonnet' }],
        });
      },
      close() {
        engine.closes += 1;
        engine.output.end();
      },
    } as unknown as Query;
  }) as unknown as StartQuery;

  const harness: Omit<Harness, 'session'> = {
    engine,
    events: [],
    capabilities: [],
    frames: [],
    permissionRequests: [],
    aborted: [],
    closed: { times: 0 },
    answer: { next: { decision: 'allow', remember: false, answers: {} } },
  };
  const session = createClaudeCodeRuntime(startQuery).startSession({
    sessionId: 's1',
    cwd: '/repos/shop',
    permissionMode: 'default',
    resumeClaudeSessionId: null,
    forkConversation: false,
    model: null,
    effort: null,
    instructions: null,
    configDirectory: null,
    costSoFarUsd: 0,
    handlers: {
      onEvent: (event) => {
        if (event.type === 'session.capabilities') harness.capabilities.push(event);
        else harness.events.push(event);
      },
      onLive: (frame) => harness.frames.push(frame),
      onPermissionRequest: (request) => {
        harness.permissionRequests.push(request);
        return Promise.resolve(harness.answer.next);
      },
      onPermissionAborted: (requestId) => harness.aborted.push(requestId),
      onClosed: () => {
        harness.closed.times += 1;
      },
    },
    ...overrides,
  });
  return { ...harness, session };
}

async function settled(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
}

async function firstPrompt(engine: FakeEngine): Promise<SDKUserMessage> {
  if (!engine.prompt) throw new Error('the engine was not started');
  const result = await engine.prompt[Symbol.asyncIterator]().next();
  if (result.done) throw new Error('the prompt stream ended without a message');
  return result.value;
}

function permissionContext(extra: Record<string, unknown> = {}) {
  return {
    signal: new AbortController().signal,
    toolUseID: 'tool-1',
    requestId: 'runtime-1',
    ...extra,
  } as Parameters<NonNullable<Options['canUseTool']>>[2];
}

describe('a session of the engine', () => {
  it('starts in the project folder with the same configuration the terminal reads', () => {
    const { engine } = start();
    expect(engine.options).toMatchObject({
      cwd: '/repos/shop',
      permissionMode: 'default',
      settingSources: ['user', 'project', 'local'],
      systemPrompt: { type: 'preset', preset: 'claude_code' },
      tools: { type: 'preset', preset: 'claude_code' },
    });
    expect(engine.options).not.toHaveProperty('resume');
  });

  it('the rules the project denies go to the engine as rules it never lets through', () => {
    const { engine } = start({ deniedRules: ['Bash(git push:*)', 'WebFetch'] });
    expect(engine.options.disallowedTools).toEqual(['Bash(git push:*)', 'WebFetch']);
  });

  it('a project without denied rules asks the engine to deny nothing', () => {
    expect(start().engine.options).not.toHaveProperty('disallowedTools');
    expect(start({ deniedRules: [] }).engine.options).not.toHaveProperty('disallowedTools');
  });

  it('a session asked to only read starts with the reading tools and none of the configuration', () => {
    const { engine } = start({ toolset: { kind: 'read_only', roots: ['/repos/shop'] } });
    expect(engine.options).toMatchObject({
      cwd: '/repos/shop',
      settingSources: [],
      tools: ['Read', 'Glob', 'Grep'],
      mcpServers: {},
      additionalDirectories: ['/repos/shop'],
    });
    expect(engine.options.hooks).toBeUndefined();
  });

  it('resumes the previous conversation when there is one', () => {
    const { engine } = start({ resumeClaudeSessionId: 'claude-42' });
    expect(engine.options.resume).toBe('claude-42');
  });

  it('never starts without asking: the dangerous mode is not requested', () => {
    const { engine } = start();
    expect(engine.options.allowDangerouslySkipPermissions).toBeUndefined();
    expect(engine.options.permissionMode).not.toBe('bypassPermissions');
  });

  it('a message sent by the person reaches the engine with its image', async () => {
    const { engine, session } = start();
    session.send({
      messageId: 'message-1',
      text: 'Finish this:',
      images: [{ mediaType: 'image/png', dataBase64: 'AAAA' }],
      priority: 'now',
    });
    const message = await firstPrompt(engine);
    expect(message).toMatchObject({ type: 'user', priority: 'now' });
    expect(message.message.content).toHaveLength(2);
  });

  it('what the engine says becomes events in the order it was said', async () => {
    const { engine, events } = start();
    engine.output.push(
      sdk({
        type: 'assistant',
        parent_tool_use_id: null,
        message: {
          role: 'assistant',
          model: 'model-main-5',
          content: [
            { type: 'text', text: 'Checking.' },
            { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'gh pr view 12' } },
          ],
        },
      }),
    );
    await settled();
    expect(events.map((event) => event.type)).toEqual([
      'agent.observed',
      'message.assistant',
      'tool.started',
    ]);
  });

  it('text still being written is passed on as live text, not as an event', async () => {
    const { engine, events, frames } = start();
    engine.output.push(
      sdk({
        type: 'stream_event',
        parent_tool_use_id: null,
        event: {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'text_delta', text: 'Chec' },
        },
      }),
    );
    await settled();
    expect(frames).toMatchObject([{ live: 'text', kind: 'text', text: 'Chec' }]);
    expect(events).toEqual([]);
  });

  it('asks the engine for the text as it is written and for the hooks it runs', () => {
    const { options } = start().engine;
    expect(options.includePartialMessages).toBe(true);
    expect(options.includeHookEvents).toBe(true);
  });

  it('what the engine is doing right now is passed on live and still recorded when it matters', async () => {
    const { engine, events, frames } = start();
    engine.output.push(
      sdk({
        type: 'system',
        subtype: 'status',
        status: null,
        compact_result: 'failed',
        compact_error: 'no room',
      }),
    );
    await settled();
    expect(frames).toMatchObject([
      { live: 'activity', activity: { kind: 'compacting', phase: 'failed' } },
    ]);
    expect(events).toMatchObject([
      { type: 'session.notice', payload: { code: 'compaction_failed' } },
    ]);
  });

  it('a conversation taken from the history can be continued or forked', () => {
    const continued = start({ resumeClaudeSessionId: 'claude-42' }).engine.options;
    const forked = start({ resumeClaudeSessionId: 'claude-42', forkConversation: true }).engine
      .options;
    expect(continued).toMatchObject({ resume: 'claude-42', forkSession: false });
    expect(forked).toMatchObject({ resume: 'claude-42', forkSession: true });
  });

  it('a denial by the automatic mode can wait for the person for hours', () => {
    const [matcher] = start().engine.options.hooks?.PermissionDenied ?? [];
    expect(matcher?.timeout).toBeGreaterThanOrEqual(60 * 60);
  });

  it('a permission request waits for the person and returns the decision', async () => {
    const harness = start();
    harness.answer.next = { decision: 'deny', message: 'Not now.' };
    const result = await harness.engine.options.canUseTool?.(
      'Bash',
      { command: 'gh pr ready 12' },
      permissionContext({ title: 'Run a command', suggestions: [{ type: 'setMode' }] }),
    );
    expect(harness.permissionRequests).toMatchObject([
      { requestId: 'runtime-1', toolName: 'Bash', title: 'Run a command', canRemember: true },
    ]);
    expect(result).toEqual({ behavior: 'deny', message: 'Not now.' });
  });

  it('a request that must not be remembered does not offer it', async () => {
    const harness = start();
    await harness.engine.options.canUseTool?.(
      'Bash',
      {},
      permissionContext({ suggestions: [{ type: 'setMode' }], suppressAlwaysAllowRule: true }),
    );
    expect(harness.permissionRequests[0]?.canRemember).toBe(false);
  });

  it('a question carries its options and the answers go back in the tool input', async () => {
    const harness = start();
    harness.answer.next = {
      decision: 'allow',
      remember: false,
      answers: { 'Which card?': 'Story' },
    };
    const input = {
      questions: [{ question: 'Which card?', header: 'Card', options: [{ label: 'Story' }] }],
    };
    const result = await harness.engine.options.canUseTool?.(
      'AskUserQuestion',
      input,
      permissionContext(),
    );
    expect(harness.permissionRequests[0]?.questions).toEqual([
      {
        question: 'Which card?',
        header: 'Card',
        multiSelect: false,
        options: [{ label: 'Story', description: '' }],
      },
    ]);
    expect(result).toEqual({
      behavior: 'allow',
      updatedInput: { ...input, answers: { 'Which card?': 'Story' } },
    });
  });

  it('a request the engine cancels is reported as aborted', async () => {
    const harness = start();
    const controller = new AbortController();
    let release: (resolution: AttentionResolution) => void = () => undefined;
    const waiting = new Promise<AttentionResolution>((resolve) => {
      release = resolve;
    });
    const overridden = start({
      handlers: {
        onEvent: () => undefined,
        onLive: () => undefined,
        onPermissionRequest: () => waiting,
        onPermissionAborted: (requestId) => harness.aborted.push(requestId),
        onClosed: () => undefined,
      },
    });
    const pending = overridden.engine.options.canUseTool?.(
      'Bash',
      {},
      permissionContext({ signal: controller.signal, requestId: 'runtime-7' }),
    );
    controller.abort();
    release({ decision: 'deny', message: '' });
    await pending;
    expect(harness.aborted).toEqual(['runtime-7']);
  });

  it('the effort seen on a tool use is reported and the tool is let through', async () => {
    const { engine, events } = start();
    const [hook] = engine.options.hooks?.PreToolUse?.[0]?.hooks ?? [];
    const output = await hook?.(
      {
        hook_event_name: 'PreToolUse',
        session_id: 'claude-1',
        transcript_path: '/tmp/t.jsonl',
        cwd: '/repos/shop',
        tool_name: 'Bash',
        tool_input: {},
        tool_use_id: 't1',
        effort: { level: 'high' },
      },
      't1',
      { signal: new AbortController().signal },
    );
    expect(output).toEqual({ continue: true });
    expect(events).toMatchObject([{ type: 'agent.observed', payload: { effort: 'high' } }]);
  });

  it('instructions from the panel are appended to the prompt of claude code, never replace it', () => {
    const plain = start().engine.options.systemPrompt;
    const guided = start({ instructions: 'Use two levels.' }).engine.options.systemPrompt;
    expect(plain).toEqual({ type: 'preset', preset: 'claude_code' });
    expect(guided).toEqual({ type: 'preset', preset: 'claude_code', append: 'Use two levels.' });
  });

  it('without a choice the session runs on the engine defaults', () => {
    const { options } = start().engine;
    expect(options).not.toHaveProperty('model');
    expect(options).not.toHaveProperty('effort');
  });

  it('the model and effort chosen for the session are asked of the engine at the start', () => {
    const { options } = start({ model: 'opus', effort: 'high' }).engine;
    expect(options).toMatchObject({ model: 'opus', effort: 'high' });
  });

  it('a change of model and effort in the middle of the session reaches the engine', async () => {
    const { engine, session } = start();
    await session.setEngine('haiku', 'low');
    await session.setEngine(null, null);
    expect(engine.models).toEqual(['haiku', undefined]);
    expect(engine.efforts).toEqual(['low', null]);
  });

  it('the models and agent types the engine offers are reported once it starts', async () => {
    const { capabilities } = start();
    await settled();
    expect(capabilities).toEqual([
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
            { value: 'haiku', displayName: 'Haiku', description: 'Quick work', effortLevels: [] },
          ],
          agentTypes: [{ name: 'code-review', description: 'Reviews a diff', model: 'sonnet' }],
        },
      },
    ]);
  });

  it('interrupting and changing the mode reach the engine', async () => {
    const { engine, session } = start();
    await session.interrupt();
    await session.setPermissionMode('plan');
    expect(engine.interrupts).toBe(1);
    expect(engine.modes).toEqual(['plan']);
  });

  it('an engine that dies is reported as a failed session, with what it printed', async () => {
    const { engine, events, closed } = start();
    engine.options.stderr?.('credentials expired\n');
    engine.failWith = new Error('process exited with code 1');
    engine.output.end();
    await settled();
    expect(events).toEqual([
      {
        type: 'session.failed',
        payload: { sessionId: 's1', message: 'process exited with code 1\ncredentials expired' },
      },
    ]);
    expect(closed.times).toBe(1);
  });

  it('closing a session is not a failure and happens once', async () => {
    const { engine, session, events, closed } = start();
    session.close();
    session.close();
    await settled();
    expect(engine.closes).toBe(1);
    expect(events).toEqual([]);
    expect(closed.times).toBe(1);
  });

  it('nothing is sent to an engine that already closed', async () => {
    const { engine, session } = start();
    session.close();
    await settled();
    await session.interrupt();
    expect(engine.interrupts).toBe(0);
  });
});

describe('the account a session runs on', () => {
  it('without an account folder the session uses the login of the machine', () => {
    expect(start().engine.options.env).not.toHaveProperty('CLAUDE_CONFIG_DIR');
  });

  it('with an account folder the engine is pointed at that folder', () => {
    const { engine } = start({ configDirectory: '/accounts/personal' });
    expect(engine.options.env).toMatchObject({ CLAUDE_CONFIG_DIR: '/accounts/personal' });
  });
});

describe('who is signed in to an account, and how much of the plan is used', () => {
  const NO_USAGE = { rate_limits_available: false, rate_limits: null };

  function probing(
    answer: () => Promise<Record<string, unknown>>,
    usage: () => Promise<Record<string, unknown>> = () => Promise.resolve(NO_USAGE),
  ) {
    const seen: { options: Options | undefined; closes: number; usageAsked: unknown[] } = {
      options: undefined,
      closes: 0,
      usageAsked: [],
    };
    const startQuery = ((parameters: { options?: Options }) => {
      seen.options = parameters.options;
      return {
        accountInfo: answer,
        usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET(asked: unknown) {
          seen.usageAsked.push(asked);
          return usage();
        },
        close() {
          seen.closes += 1;
        },
      } as unknown as Query;
    }) as unknown as StartQuery;
    return { seen, runtime: createClaudeCodeRuntime(startQuery) };
  }

  const signedIn = () =>
    Promise.resolve({ email: 'me@example.test', organization: 'Shop', subscriptionType: 'team' });

  it('the engine answers from the folder of that account, without keeping a conversation', async () => {
    const { seen, runtime } = probing(signedIn);
    expect((await runtime.inspectAccount('/accounts/work')).account).toEqual({
      organization: 'Shop',
      plan: 'team',
      email: 'me@example.test',
      authentication: null,
    });
    expect(seen.options?.env).toMatchObject({ CLAUDE_CONFIG_DIR: '/accounts/work' });
    expect(seen.options?.persistSession).toBe(false);
    expect(seen.closes).toBe(1);
  });

  it('an account folder with nobody signed in has no identity, and its usage is not asked', async () => {
    const { seen, runtime } = probing(() =>
      Promise.resolve({ apiProvider: 'firstParty', tokenSource: 'none', apiKeySource: 'none' }),
    );
    expect(await runtime.inspectAccount('/accounts/empty')).toEqual({ account: null, usage: null });
    expect(seen.usageAsked).toEqual([]);
    expect(seen.closes).toBe(1);
  });

  it('an engine that fails to answer counts as nobody signed in', async () => {
    const { seen, runtime } = probing(() => Promise.reject(new Error('not signed in')));
    expect((await runtime.inspectAccount(null)).account).toBeNull();
    expect(seen.closes).toBe(1);
  });

  it('an account that uses a key says so instead of a plan', async () => {
    const { runtime } = probing(() => Promise.resolve({ apiKeySource: 'ANTHROPIC_API_KEY' }));
    expect((await runtime.inspectAccount(null)).account).toMatchObject({
      plan: null,
      authentication: 'ANTHROPIC_API_KEY',
    });
  });

  it('the windows of the plan come as fractions, with the weekly window of a model by its name', async () => {
    const { seen, runtime } = probing(signedIn, () =>
      Promise.resolve({
        rate_limits_available: true,
        rate_limits: {
          five_hour: { utilization: 42, resets_at: '2026-11-25T16:00:00.500+00:00' },
          seven_day: { utilization: 18, resets_at: '2026-11-28T16:00:00+00:00' },
          seven_day_opus: null,
          model_scoped: [{ display_name: 'Fable', utilization: 68, resets_at: null }],
        },
      }),
    );
    expect((await runtime.inspectAccount(null)).usage).toEqual({
      windows: [
        {
          limitType: 'five_hour',
          label: null,
          utilization: 0.42,
          resetsAt: '2026-11-25T16:00:00.500Z',
        },
        {
          limitType: 'seven_day',
          label: null,
          utilization: 0.18,
          resetsAt: '2026-11-28T16:00:00.000Z',
        },
        { limitType: 'model:Fable', label: 'Fable', utilization: 0.68, resetsAt: null },
      ],
    });
    expect(seen.usageAsked).toEqual([{ skipBehaviors: true }]);
  });

  it('a window the plan does not have, or without a reading, is left out', async () => {
    const { runtime } = probing(signedIn, () =>
      Promise.resolve({
        rate_limits_available: true,
        rate_limits: { five_hour: null, seven_day: { utilization: null, resets_at: null } },
      }),
    );
    expect((await runtime.inspectAccount(null)).usage).toEqual({ windows: [] });
  });

  it('an account without plan limits, or an engine that cannot tell the usage, has no usage', async () => {
    const withKey = probing(signedIn);
    expect((await withKey.runtime.inspectAccount(null)).usage).toBeNull();
    const broken = probing(signedIn, () => Promise.reject(new Error('unknown request')));
    expect(await broken.runtime.inspectAccount(null)).toMatchObject({
      account: { plan: 'team' },
      usage: null,
    });
  });
});

describe('a call that waits for its turn on the machine', () => {
  const heavyCall = {
    hook_event_name: 'PreToolUse',
    session_id: 'claude-1',
    transcript_path: '/t.jsonl',
    cwd: '/repos/shop',
    tool_name: 'Bash',
    tool_input: { command: 'yarn ci' },
    tool_use_id: 'tool-1',
  } as const;

  function holding(harnessOptions: {
    onToolAboutToRun?: StartSessionOptions['handlers']['onToolAboutToRun'];
  }) {
    const { engine } = start({
      handlers: {
        onEvent: () => undefined,
        onLive: () => undefined,
        onPermissionRequest: () => Promise.resolve({ decision: 'deny', message: '' }),
        onPermissionAborted: () => undefined,
        onClosed: () => undefined,
        ...harnessOptions,
      },
    });
    const matcher = engine.options.hooks?.PreToolUse?.[0];
    const run = (signal = new AbortController().signal) =>
      matcher!.hooks[0]!(heavyCall, 'tool-1', { signal });
    return { matcher, run };
  }

  it('runs only after the panel lets it, and the agent is told why it took long', async () => {
    let letIn: (note: string | null) => void = () => undefined;
    const asked: unknown[] = [];
    const { run } = holding({
      onToolAboutToRun: (call) => {
        asked.push(call);
        return new Promise((resolve) => {
          letIn = resolve;
        });
      },
    });
    let decided = false;
    const decision = run().then((output) => {
      decided = true;
      return output;
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(decided).toBe(false);
    expect(asked).toEqual([
      { toolUseId: 'tool-1', toolName: 'Bash', agentId: null, input: { command: 'yarn ci' } },
    ]);
    letIn('held for 3 min');
    expect(await decision).toEqual({
      hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: 'held for 3 min' },
    });
  });

  it('a call let in right away carries no note and decides nothing about permission', async () => {
    const { run } = holding({ onToolAboutToRun: () => Promise.resolve(null) });
    expect(await run()).toEqual({ continue: true });
  });

  it('without anyone to ask, no call is held', async () => {
    const { run } = holding({});
    expect(await run()).toEqual({ continue: true });
  });

  it('may be held for hours before the engine gives up', () => {
    const { matcher } = holding({});
    expect(matcher?.timeout).toBeGreaterThanOrEqual(60 * 60 * 6); // 6 h
  });
});
