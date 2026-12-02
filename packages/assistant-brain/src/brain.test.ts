import {
  type HookCallback,
  type HookCallbackMatcher,
  type HookInput,
  type SDKUserMessage,
  SYSTEM_PROMPT_DYNAMIC_BOUNDARY,
} from '@anthropic-ai/claude-agent-sdk';
import {
  type CallFacts,
  type ConnectorServer,
  createAssistantGate,
  createScriptedChecker,
  createScriptedJudge,
  createScriptedRelay,
  type ScreenOutcome,
  type ToolCall,
} from '@crowd-control/assistant-gate';
import { assistantToolId, type UserUtterance } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import {
  type BrainInit,
  type BrainText,
  type BrainTurnResult,
  createAssistantBrain,
} from './brain.ts';
import { messageForTheModel } from './guard.ts';
import { FIXED_RULES, type Persona, systemPrompt, turnText } from './prompt.ts';
import { createFakeTransport, flush, sdk, sentTexts } from './testing/fake-query.ts';

const PERSONA: Persona = {
  name: 'Case',
  text: 'Fala curta, humor seco.',
  traits: { honestidade: 90, humor: 75 },
};

const SAID: UserUtterance = {
  id: 'utterance-1',
  source: 'microphone',
  text: 'como estão os projetos?',
  capturedAt: '2026-11-28T12:00:00.000Z',
  overlapsAssistantSpeech: false,
};

interface StubGate {
  turns: (UserUtterance | null)[];
  typed: (string | null)[];
  calls: { call: ToolCall; facts: CallFacts | undefined }[];
  next: ScreenOutcome;
  connectorLists: { allowed: readonly string[]; servers: readonly ConnectorServer[] }[];
}

function startBrain(
  overrides: { gate?: Parameters<typeof createAssistantBrain>[0]['gate'] } = {},
  factsOf?: (call: ToolCall) => Promise<CallFacts>,
) {
  const transport = createFakeTransport();
  const stub: StubGate = {
    turns: [],
    typed: [],
    calls: [],
    next: { verdict: 'run', gateClass: 'free', itemId: null },
    connectorLists: [],
  };
  const seen = {
    texts: [] as BrainText[],
    inits: [] as BrainInit[],
    results: [] as BrainTurnResult[],
    failures: [] as string[],
    closes: 0,
  };
  const brain = createAssistantBrain({
    startQuery: transport.startQuery,
    dataDirectory: '/data/assistant',
    configDirectory: '/accounts/work',
    model: 'opus',
    persona: PERSONA,
    gate: overrides.gate ?? {
      startTurn: (utterance, typed = null) => {
        stub.turns.push(utterance);
        stub.typed.push(typed);
      },
      setConnectorTools: (allowed, servers) => stub.connectorLists.push({ allowed, servers }),
      screen: (call, facts) => {
        stub.calls.push({ call, facts });
        return Promise.resolve(stub.next);
      },
    },
    ...(factsOf ? { factsOf } : {}),
    parentEnvironment: { PATH: '/bin', CLAUDECODE: '1', CLAUDE_CONFIG_DIR: '/elsewhere' },
    handlers: {
      onText: (text) => seen.texts.push(text),
      onInit: (init) => seen.inits.push(init),
      onTurnEnd: (result) => seen.results.push(result),
      onFailed: (message) => seen.failures.push(message),
      onClosed: () => {
        seen.closes += 1;
      },
    },
  });
  return { brain, transport, stub, seen };
}

function preToolUseHook(options: { hooks?: Partial<Record<string, HookCallbackMatcher[]>> }) {
  const hook = options.hooks?.PreToolUse?.[0]?.hooks[0];
  if (!hook) throw new Error('no PreToolUse hook');
  return hook;
}

function callHook(hook: HookCallback, toolName: string, toolInput: unknown) {
  const input = {
    hook_event_name: 'PreToolUse',
    session_id: 'claude-1',
    transcript_path: '/t',
    cwd: '/data/assistant',
    tool_name: toolName,
    tool_input: toolInput,
    tool_use_id: 'toolu_1',
  } as HookInput;
  return hook(input, 'toolu_1', { signal: new AbortController().signal });
}

function textDelta(text: string) {
  return sdk({
    type: 'stream_event',
    parent_tool_use_id: null,
    event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
  });
}

function resultMessage() {
  return sdk({
    type: 'result',
    subtype: 'success',
    is_error: false,
    duration_ms: 1,
    total_cost_usd: 0,
    usage: {
      input_tokens: 0,
      output_tokens: 0,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
    },
  });
}

function sentences(texts: readonly BrainText[]): string[] {
  return texts.flatMap((text) => (text.kind === 'sentence' ? [text.text] : []));
}

describe('the assistant session', () => {
  it('runs with a closed tool list and no settings, skills or MCP servers from disk', () => {
    const { transport } = startBrain();
    const { options } = transport.last();
    expect(options.tools).toEqual(['ToolSearch']);
    expect(options.disallowedTools).not.toContain('ToolSearch');
    expect(options.env).toMatchObject({ ENABLE_TOOL_SEARCH: 'true' });
    expect(options.allowedTools).toEqual([]);
    expect(options.disallowedTools).toEqual(
      expect.arrayContaining([
        'Bash',
        'Write',
        'Edit',
        'NotebookEdit',
        'WebFetch',
        'Agent',
        'Skill',
      ]),
    );
    expect(options.strictMcpConfig).toBe(true);
    expect(options.settingSources).toEqual([]);
    expect(options.skills).toEqual([]);
    expect(options.permissionMode).toBe('default');
    expect(options.cwd).toBe('/data/assistant');
    expect(options.persistSession).toBe(true);
    expect(options.mcpServers).toEqual({});
  });

  it('runs on the account in use, without the variables of the session that started it', () => {
    const { transport } = startBrain();
    const { env, model } = transport.last().options;
    expect(env).toMatchObject({ PATH: '/bin', CLAUDE_CONFIG_DIR: '/accounts/work' });
    expect(env).not.toHaveProperty('CLAUDECODE');
    expect(model).toBe('opus');
  });

  it('assembles the system prompt from the fixed rules, the persona text and its numbers', () => {
    const { transport } = startBrain();
    const prompt = transport.last().options.systemPrompt as string[];
    expect(prompt[0]).toBe(FIXED_RULES);
    expect(prompt[1]).toBe(SYSTEM_PROMPT_DYNAMIC_BOUNDARY);
    expect(prompt[2]).toBe(
      'Seu nome é Case.\n\nFala curta, humor seco.\n\nAjustes da personalidade:\n- honestidade: 90%\n- humor: 75%',
    );
  });

  it('a persona with no numbers has no section for them', () => {
    const transport = createFakeTransport();
    createAssistantBrain({
      startQuery: transport.startQuery,
      dataDirectory: '/data',
      configDirectory: null,
      model: 'opus',
      persona: { name: 'Case', text: 'Seco.', traits: {} },
      gate: {
        startTurn: () => undefined,
        screen: () => Promise.reject(new Error('unused')),
        setConnectorTools: () => undefined,
      },
      handlers: {
        onText: () => undefined,
        onInit: () => undefined,
        onTurnEnd: () => undefined,
        onFailed: () => undefined,
        onClosed: () => undefined,
      },
    });
    expect((transport.last().options.systemPrompt as string[])[2]).toBe(
      'Seu nome é Case.\n\nSeco.',
    );
    expect(transport.last().options.env).not.toHaveProperty('CLAUDE_CONFIG_DIR');
  });

  it('the images of a turn go before its words, as images the model reads', async () => {
    const { brain, transport } = startBrain();
    brain.send({
      context: null,
      utterance: SAID,
      notice: null,
      images: [{ mediaType: 'image/png', base64: 'iVBORw==' }],
    });
    const { prompt } = transport.last();
    if (typeof prompt === 'string') throw new Error('the session got a single prompt');
    const next: IteratorResult<SDKUserMessage> = await prompt[Symbol.asyncIterator]().next();
    expect(next.done === true ? null : next.value.message.content).toEqual([
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw==' } },
      { type: 'text', text: 'A pessoa disse: “como estão os projetos?”' },
    ]);
  });

  it('the service context goes in the user turn, never in the system prompt', async () => {
    const { brain, transport, stub } = startBrain();
    brain.send({ context: 'shop: sessão parada esperando você', utterance: SAID, notice: null });
    const [text] = await sentTexts(transport.last(), 1);
    expect(text).toBe(
      'Contexto do serviço:\nshop: sessão parada esperando você\n\nA pessoa disse: “como estão os projetos?”',
    );
    expect((transport.last().options.systemPrompt as string[]).join('\n')).not.toContain('shop');
    expect(stub.turns).toEqual([SAID]);
  });

  it('a turn never starts with a slash, so words never become a command', () => {
    const text = turnText({
      context: null,
      utterance: { ...SAID, text: '/clear' },
      notice: null,
    });
    expect(text.startsWith('/')).toBe(false);
    expect(turnText({ context: null, utterance: null, notice: null })).toBe(
      'Nada mudou desde o último turno.',
    );
    expect(turnText({ context: null, utterance: null, notice: 'Item item-1 aprovado.' })).toBe(
      'Aviso do serviço:\nItem item-1 aprovado.',
    );
  });

  it('a turn that came from an event starts a turn with no utterance in the gate', () => {
    const { brain, stub } = startBrain();
    brain.send({ context: null, utterance: null, notice: 'Mensagem nova no Slack.' });
    expect(stub.turns).toEqual([null]);
    expect(stub.typed).toEqual([null]);
  });

  it('what the person typed reaches the gate as their words', () => {
    const { brain, stub } = startBrain();
    brain.send({
      context: null,
      utterance: null,
      notice: 'Pedido escrito.',
      typed: 'abre o YouTube',
    });
    expect(stub.typed).toEqual(['abre o YouTube']);
  });
});

describe('every tool call goes through the gate', () => {
  it('a call the gate releases is allowed', async () => {
    const { transport, stub } = startBrain();
    const result = await callHook(preToolUseHook(transport.last().options), 'mcp__x__y', { a: 1 });
    expect(result).toMatchObject({ hookSpecificOutput: { permissionDecision: 'allow' } });
    expect(stub.calls[0]?.call).toEqual({ toolName: 'mcp__x__y', input: { a: 1 } });
  });

  it('a call the gate does not release is denied with the reason for the model', async () => {
    const { transport, stub } = startBrain();
    stub.next = { verdict: 'refused', reason: 'unknown_tool' };
    const result = await callHook(preToolUseHook(transport.last().options), 'Bash', {});
    expect(result).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: messageForTheModel('Bash', stub.next),
      },
    });
  });

  it('the facts of a call come from the tool layer, not from the model', async () => {
    const facts: CallFacts = { pageUrl: 'https://example.com', field: 'password' };
    const { transport, stub } = startBrain({}, () => Promise.resolve(facts));
    await callHook(preToolUseHook(transport.last().options), 'mcp__assistant__browser_type', {});
    expect(stub.calls[0]?.facts).toEqual(facts);
  });

  it('the hook blocks the call when it fails, and only answers tool calls', async () => {
    const { transport } = startBrain();
    const { options } = transport.last();
    expect(options.hooks?.PreToolUse?.[0]?.onFailure).toBe('block');
    const hook = preToolUseHook(options);
    const other = { hook_event_name: 'Stop', session_id: 's' } as unknown as HookInput;
    expect(await hook(other, undefined, { signal: new AbortController().signal })).toEqual({});
  });

  it('no permission prompt and no skill shell command is answered with a yes', async () => {
    const { transport } = startBrain();
    const { options } = transport.last();
    const prompt = await options.canUseTool?.(
      'Bash',
      {},
      { signal: new AbortController().signal, toolUseID: 't', requestId: 'r' },
    );
    expect(prompt).toMatchObject({ behavior: 'deny' });
    const skillShell = options.hooks?.PreSkillShellCommand?.[0];
    expect(skillShell?.onFailure).toBe('block');
    const answer = await skillShell?.hooks[0]?.({} as HookInput, undefined, {
      signal: new AbortController().signal,
    });
    expect(answer).toMatchObject({ hookSpecificOutput: { permissionDecision: 'deny' } });
  });

  it('with the real gate, an unknown tool is denied and an outward action is held', async () => {
    const gate = createAssistantGate({
      judge: createScriptedJudge(() => []),
      relay: createScriptedRelay(() => 'no'),
      checker: createScriptedChecker(() => 'ask'),
      settings: { read: () => undefined },
      record: () => undefined,
      now: () => new Date('2026-11-28T12:00:00.000Z'),
      newId: () => 'item-1',
    });
    const { transport } = startBrain({ gate });
    const hook = preToolUseHook(transport.last().options);
    expect(await callHook(hook, 'Bash', { command: 'ls' })).toMatchObject({
      hookSpecificOutput: { permissionDecision: 'deny' },
    });
    const merge = await callHook(hook, assistantToolId('merge'), {
      projectId: 'shop',
      pullRequest: '#12',
    });
    expect(merge).toMatchObject({
      hookSpecificOutput: {
        permissionDecision: 'deny',
        permissionDecisionReason: expect.stringContaining('item-1') as unknown,
      },
    });
  });
});

describe('what the model reads when a call is not released', () => {
  const item = {
    id: 'item-7',
    assistantId: 'root',
    toolName: assistantToolId('setting_change'),
    gateClass: 'authorize' as const,
    payload: { key: 'model', value: 'opus' },
    payloadDigest: 'x'.repeat(64),
    summary: 'Mudar o modelo',
    spoken: 'Mudar o modelo',
    state: 'approved' as const,
    proposedAt: '2026-11-28T12:00:00.000Z',
    shownAt: null,
    readOutEndedAt: '2026-11-28T12:00:01.000Z',
    expiresAt: '2026-11-28T12:02:00.000Z',
    ceilingAt: '2026-11-28T12:10:00.000Z',
    replaces: null,
    setting: null,
    undo: true,
  };

  it('an approved undo tells the exact call that runs it', () => {
    expect(
      messageForTheModel(assistantToolId('setting_undo'), { verdict: 'held', item }),
    ).toContain(
      `call ${assistantToolId('setting_change')} with exactly {"key":"model","value":"opus"}`,
    );
  });

  it('a held item says that nothing the model writes approves it', () => {
    expect(
      messageForTheModel(item.toolName, { verdict: 'held', item: { ...item, state: 'proposed' } }),
    ).toContain('Nothing you write approves it');
  });

  it('a hand-off names the call that brings the screen to the front', () => {
    expect(
      messageForTheModel('x', {
        verdict: 'hand_off',
        handOff: { toolName: 'mcp__assistant__focus_terminal', input: { sessionId: 's' } },
      }),
    ).toContain('mcp__assistant__focus_terminal');
    expect(messageForTheModel('x', { verdict: 'run', gateClass: 'free', itemId: null })).toBe(
      'Released by the assistant gate.',
    );
  });

  it('a setting refused for its value gives the range, and says not to pick another value', () => {
    const message = messageForTheModel('x', {
      verdict: 'refused',
      reason: 'invalid_input',
      detail: 'speechRate accepts a number from 0.7 to 1.3.',
    });
    expect(message).toContain('speechRate accepts a number from 0.7 to 1.3.');
    expect(message).toContain('never pick a value they did not ask for');
  });
});

describe('what the session reports', () => {
  it('reports the tools and MCP servers the session started with', async () => {
    const { transport, seen } = startBrain();
    transport.last().output.push(
      sdk({
        type: 'system',
        subtype: 'init',
        model: 'claude-opus',
        tools: ['mcp__assistant__merge'],
        mcp_servers: [
          { name: 'assistant', status: 'connected', source: 'sdk' },
          { name: 'claude.ai Slack', status: 'needs-auth' },
        ],
      }),
    );
    await flush();
    expect(seen.inits).toEqual([
      {
        sessionId: 'claude-1',
        model: 'claude-opus',
        tools: ['mcp__assistant__merge'],
        mcpServers: [
          { name: 'assistant', status: 'connected', source: 'sdk' },
          { name: 'claude.ai Slack', status: 'needs-auth', source: null },
        ],
      },
    ]);
  });

  it('reports text as it arrives, and the whole message when it ends', async () => {
    const { transport, seen } = startBrain();
    const delta = (text: string, parent: string | null = null, type = 'text_delta') =>
      sdk({
        type: 'stream_event',
        parent_tool_use_id: parent,
        event: { type: 'content_block_delta', index: 0, delta: { type, text } },
      });
    const { output } = transport.last();
    output.push(delta('Tudo '));
    output.push(delta('parado.'));
    output.push(delta('', null));
    output.push(delta('de outro agente', 'toolu_9'));
    output.push(delta('pensando', null, 'thinking_delta'));
    output.push(
      sdk({ type: 'stream_event', parent_tool_use_id: null, event: { type: 'message_stop' } }),
    );
    output.push(
      sdk({
        type: 'assistant',
        parent_tool_use_id: null,
        message: { content: [{ type: 'text', text: 'Tudo parado.' }, { type: 'tool_use' }] },
      }),
    );
    output.push(
      sdk({
        type: 'assistant',
        parent_tool_use_id: null,
        message: { content: [{ type: 'tool_use' }] },
      }),
    );
    output.push(
      sdk({
        type: 'assistant',
        parent_tool_use_id: 'toolu_9',
        message: { content: [{ type: 'text', text: 'x' }] },
      }),
    );
    output.push(sdk({ type: 'user', message: { content: [] } }));
    await flush();
    expect(seen.texts).toEqual([
      { kind: 'delta', text: 'Tudo ' },
      { kind: 'delta', text: 'parado.' },
      { kind: 'message', text: 'Tudo parado.' },
      { kind: 'sentence', text: 'Tudo parado.' },
    ]);
  });

  it('hands over each sentence as soon as it closes, before the message ends', async () => {
    const { transport, seen } = startBrain();
    const { output } = transport.last();
    output.push(textDelta('O build passou. Quer que eu avi'));
    await flush();
    expect(sentences(seen.texts)).toEqual(['O build passou.']);
    output.push(textDelta('se o time?'));
    output.push(resultMessage());
    await flush();
    expect(sentences(seen.texts)).toEqual(['O build passou.', 'Quer que eu avise o time?']);
  });

  it('a message that arrives whole is cut into sentences at once', async () => {
    const { transport, seen } = startBrain();
    transport.last().output.push(
      sdk({
        type: 'assistant',
        parent_tool_use_id: null,
        message: { content: [{ type: 'text', text: 'O build passou. Quer que eu avise o time?' }] },
      }),
    );
    await flush();
    expect(sentences(seen.texts)).toEqual(['O build passou.', 'Quer que eu avise o time?']);
  });

  it('cancel drops what was not handed over, and the rest of that turn is not spoken', async () => {
    const { brain, transport, seen } = startBrain();
    const { output } = transport.last();
    output.push(textDelta('O build passou. Ainda falta'));
    await flush();
    await brain.cancel();
    output.push(textDelta(' muita coisa. E mais isto aqui.'));
    output.push(
      sdk({
        type: 'assistant',
        parent_tool_use_id: null,
        message: { content: [{ type: 'text', text: 'O build passou. Ainda falta muita coisa.' }] },
      }),
    );
    output.push(resultMessage());
    output.push(textDelta('Turno novo começa aqui. '));
    await flush();
    expect(sentences(seen.texts)).toEqual(['O build passou.', 'Turno novo começa aqui.']);
  });

  it('reports the tokens and the time of each turn', async () => {
    const { transport, seen } = startBrain();
    transport.last().output.push(
      sdk({
        type: 'result',
        subtype: 'success',
        is_error: false,
        duration_ms: 2400,
        total_cost_usd: 0.03,
        usage: {
          input_tokens: 12,
          output_tokens: 40,
          cache_read_input_tokens: 3000,
          cache_creation_input_tokens: 500,
        },
      }),
    );
    await flush();
    expect(seen.results).toEqual([
      {
        isError: false,
        durationMs: 2400,
        inputTokens: 12,
        outputTokens: 40,
        cacheReadTokens: 3000,
        cacheCreationTokens: 500,
        costUsd: 0.03,
      },
    ]);
  });
});

describe('controlling the session', () => {
  it('cancel interrupts the turn, and a new model applies without restarting', async () => {
    const { brain, transport } = startBrain();
    await brain.cancel();
    await brain.changeModel('sonnet');
    expect(transport.last().interrupts).toBe(1);
    expect(transport.last().models).toEqual(['sonnet']);
    expect(transport.runs).toHaveLength(1);
  });

  it('a new persona applies from the next turn, resuming the same conversation', async () => {
    const { brain, transport, seen } = startBrain();
    transport
      .last()
      .output.push(
        sdk({ type: 'system', subtype: 'init', model: 'm', tools: [], mcp_servers: [] }),
      );
    await flush();
    brain.changePersona({ ...PERSONA, name: 'Outro' });
    expect(transport.runs).toHaveLength(1);
    brain.send({ context: null, utterance: SAID, notice: null });
    await flush();
    expect(transport.runs).toHaveLength(2);
    expect(transport.runs[0]?.closes).toBe(1);
    expect(transport.last().options.resume).toBe('claude-1');
    expect((transport.last().options.systemPrompt as string[])[2]).toContain('Seu nome é Outro.');
    expect(await sentTexts(transport.last(), 1)).toEqual([
      'A pessoa disse: “como estão os projetos?”',
    ]);
    expect(seen.closes).toBe(0);
  });

  it('a persona changed while a turn runs never cuts it: the restart waits until no turn is open', async () => {
    const { brain, transport, seen } = startBrain();
    transport
      .last()
      .output.push(
        sdk({ type: 'system', subtype: 'init', model: 'm', tools: [], mcp_servers: [] }),
      );
    brain.send({ context: null, utterance: SAID, notice: null });
    await flush();
    brain.changePersona({ ...PERSONA, answerLanguage: 'en' });
    brain.send({ context: null, utterance: null, notice: 'Aviso no meio do turno' });
    await flush();
    expect(transport.runs).toHaveLength(1);
    expect(transport.runs[0]?.closes).toBe(0);
    transport.last().output.push(textDelta('Voz trocada. '));
    transport.last().output.push(resultMessage());
    transport.last().output.push(resultMessage());
    await flush();
    expect(sentences(seen.texts)).toEqual(['Voz trocada.']);
    brain.send({ context: null, utterance: SAID, notice: null });
    await flush();
    expect(transport.runs).toHaveLength(2);
    expect(transport.last().options.resume).toBe('claude-1');
    expect((transport.last().options.systemPrompt as string[])[0]).toContain('in English');
  });

  it('an account change restarts the session on the next turn, with the tools of the new account', async () => {
    const { brain, transport, seen } = startBrain();
    transport
      .last()
      .output.push(
        sdk({ type: 'system', subtype: 'init', model: 'm', tools: [], mcp_servers: [] }),
      );
    await flush();
    const connector = { type: 'claudeai-proxy' as const, url: 'https://mcp.example/x', id: 'c1' };
    brain.changeAccount({
      configDirectory: '/accounts/personal',
      mcpServers: { 'claude.ai Gmail': connector },
      chrome: true,
    });
    expect(transport.runs).toHaveLength(1);
    brain.send({ context: null, utterance: SAID, notice: null });
    await flush();
    const { options } = transport.last();
    expect(transport.runs).toHaveLength(2);
    expect(options.env).toMatchObject({ CLAUDE_CONFIG_DIR: '/accounts/personal' });
    expect(options.mcpServers).toEqual({ 'claude.ai Gmail': connector });
    expect(options.extraArgs).toEqual({ chrome: null });
    expect(options.strictMcpConfig).toBe(true);
    expect(options.resume).toBe('claude-1');
    expect(seen.closes).toBe(0);
  });

  it('the gate gets the tools of each connector, with their annotations, read at start', async () => {
    const { brain, transport, stub } = startBrain();
    expect(stub.connectorLists).toEqual([{ allowed: [], servers: [] }]);
    const gmail = { type: 'claudeai-proxy' as const, url: 'https://mcp.example/gmail', id: 'g1' };
    const tools = [{ name: 'search_threads', annotations: { readOnly: true } }];
    brain.changeAccount({
      configDirectory: '/accounts/personal',
      mcpServers: { 'claude.ai Gmail': gmail, figma: { type: 'http', url: 'https://f' } },
      chrome: false,
    });
    transport.next.statuses = [[{ name: 'claude.ai Gmail', status: 'connected', tools }]];
    brain.send({ context: null, utterance: SAID, notice: null });
    await flush();
    expect(stub.connectorLists.slice(1)).toEqual([
      { allowed: ['claude.ai Gmail', 'figma'], servers: [] },
      {
        allowed: ['claude.ai Gmail', 'figma'],
        servers: [{ name: 'claude.ai Gmail', status: 'connected', tools }],
      },
    ]);
  });

  it('a list that arrives after the session closed is not handed to the gate', async () => {
    const transport = createFakeTransport({
      statuses: [[{ name: 'claude.ai Gmail', status: 'connected' }]],
    });
    const lists: unknown[] = [];
    const brain = createAssistantBrain({
      startQuery: transport.startQuery,
      dataDirectory: '/data',
      configDirectory: null,
      model: 'opus',
      persona: PERSONA,
      mcpServers: { 'claude.ai Gmail': { type: 'claudeai-proxy', url: 'https://x', id: 'g' } },
      gate: {
        startTurn: () => undefined,
        screen: () => Promise.reject(new Error('unused')),
        setConnectorTools: (allowed, servers) => lists.push({ allowed, servers }),
      },
      handlers: {
        onText: () => undefined,
        onInit: () => undefined,
        onTurnEnd: () => undefined,
        onFailed: () => undefined,
        onClosed: () => undefined,
      },
    });
    brain.close();
    await flush();
    expect(lists).toEqual([{ allowed: ['claude.ai Gmail'], servers: [] }]);
  });

  it('without Claude in Chrome, no extra argument reaches the session', () => {
    const { transport } = startBrain();
    expect(transport.last().options.extraArgs).toBeUndefined();
  });

  it('a failure reports the reason with the end of stderr, and the session closes', async () => {
    const { brain, transport, seen } = startBrain();
    const run = transport.last();
    run.options.stderr?.('auth expired\n');
    run.failWith = new Error('process exited');
    run.output.end();
    await flush();
    expect(seen.failures).toEqual(['process exited\nauth expired']);
    expect(seen.closes).toBe(1);
    brain.send({ context: null, utterance: SAID, notice: null });
    await brain.cancel();
    await brain.changeModel('haiku');
    expect(run.interrupts).toBe(0);
    expect(run.models).toEqual([]);
  });

  it('a failure with nothing on stderr reports only the reason', async () => {
    const { transport, seen } = startBrain();
    transport.last().failWith = new Error('boom');
    transport.last().output.end();
    await flush();
    expect(seen.failures).toEqual(['boom']);
  });

  it('closing ends the session once, with no failure reported', async () => {
    const { brain, transport, seen } = startBrain();
    transport.last().failWith = new Error('closed by us');
    brain.close();
    brain.close();
    await flush();
    expect(transport.last().closes).toBe(1);
    expect(seen.failures).toEqual([]);
    expect(seen.closes).toBe(1);
  });
});

describe('what the service checks before the gate, and a compaction', () => {
  it('a call the service holds before the gate is denied with its message, and the gate never sees it', async () => {
    const transport = createFakeTransport();
    const screened: ToolCall[] = [];
    createAssistantBrain({
      startQuery: transport.startQuery,
      dataDirectory: '/data',
      configDirectory: null,
      model: 'opus',
      persona: PERSONA,
      gate: {
        startTurn: () => undefined,
        screen: (call) => {
          screened.push(call);
          return Promise.resolve({ verdict: 'run', gateClass: 'free', itemId: null });
        },
        setConnectorTools: () => undefined,
      },
      beforeGate: (call) =>
        Promise.resolve(
          call.toolName === 'mcp__assistant__agent_request' ? 'Leia o cartão antes.' : null,
        ),
      handlers: {
        onText: () => undefined,
        onInit: () => undefined,
        onTurnEnd: () => undefined,
        onFailed: () => undefined,
        onClosed: () => undefined,
      },
    });
    const hook = preToolUseHook(transport.last().options);
    expect(await callHook(hook, 'mcp__assistant__agent_request', {})).toMatchObject({
      hookSpecificOutput: {
        permissionDecision: 'deny',
        permissionDecisionReason: 'Leia o cartão antes.',
      },
    });
    expect(screened).toEqual([]);
    expect(await callHook(hook, 'mcp__assistant__read_situation', {})).toMatchObject({
      hookSpecificOutput: { permissionDecision: 'allow' },
    });
  });

  it('a compaction of the long session is reported', async () => {
    const transport = createFakeTransport();
    let compactions = 0;
    createAssistantBrain({
      startQuery: transport.startQuery,
      dataDirectory: '/data',
      configDirectory: null,
      model: 'opus',
      persona: PERSONA,
      gate: {
        startTurn: () => undefined,
        screen: () => Promise.reject(new Error('unused')),
        setConnectorTools: () => undefined,
      },
      handlers: {
        onText: () => undefined,
        onInit: () => undefined,
        onTurnEnd: () => undefined,
        onFailed: () => undefined,
        onClosed: () => undefined,
        onCompacted: () => {
          compactions += 1;
        },
      },
    });
    transport.last().output.push(
      sdk({
        type: 'system',
        subtype: 'compact_boundary',
        compact_metadata: { trigger: 'auto', pre_tokens: 1 },
      }),
    );
    await flush();
    expect(compactions).toBe(1);
  });
});

describe('the fixed rules', () => {
  it('say any setting can be changed, through the two tools, with no list of settings', () => {
    expect(FIXED_RULES).toContain(
      'look with settings_list, change with setting_change, and say in a few words what changed',
    );
    expect(FIXED_RULES).not.toMatch(/speechRate|answerLanguage|autonomy/u);
  });

  it('make it a general assistant that answers what was said and does not report status unasked', () => {
    expect(FIXED_RULES).toContain('You are a general voice assistant for one person.');
    expect(FIXED_RULES).toContain('Answer what the person just said, about anything');
    expect(FIXED_RULES).toContain(
      'Do not report the state of projects, sessions, loops or accounts unless the person asks.',
    );
    expect(FIXED_RULES).toContain('Never repeat something you already said in this conversation.');
    expect(FIXED_RULES).toContain(
      'When you cannot do something, say so once and offer what you can do.',
    );
    expect(FIXED_RULES).not.toContain('Each turn brings the situation');
  });

  it('make it type what is sensitive when asked, and leave the asking to the gate', () => {
    expect(FIXED_RULES).toContain(
      'do it with the typing tool: the gate asks the person every time',
    );
    expect(FIXED_RULES).toContain('{{secret:PROJECT:KEY}}');
  });

  it('make it act without asking for each step, without narrating each step, and quiet is fine', () => {
    expect(FIXED_RULES).toContain('Do not ask the person for permission for each step.');
    expect(FIXED_RULES).toContain(
      'Now and then, when it is natural, you may say in a few words what you are about to do',
    );
    expect(FIXED_RULES).toContain('do not narrate each step or repeat the request back');
    expect(FIXED_RULES).toContain('working quietly is fine');
    expect(FIXED_RULES).not.toContain('first say in one short sentence what you are going to do');
    expect(FIXED_RULES).not.toContain('never as a habit');
  });
});

describe('the language of the answer', () => {
  it('follows the persona: English answers when asked, Portuguese otherwise, and Portuguese is always heard', () => {
    const english = systemPrompt({ ...PERSONA, answerLanguage: 'en' })[0];
    const portuguese = systemPrompt(PERSONA)[0];
    expect(english).toContain('about anything, in English, in one or two short sentences');
    expect(english).not.toContain('in Brazilian Portuguese, in one or two');
    expect(portuguese).toContain('about anything, in Brazilian Portuguese, in one or two');
    for (const rules of [english, portuguese]) {
      expect(rules).toContain(
        'The person speaks Brazilian Portuguese: understand it as said, whatever language you answer in.',
      );
    }
  });

  it('a new answer language restarts the session with the new rules', async () => {
    const { brain, transport } = startBrain();
    brain.changePersona({ ...PERSONA, answerLanguage: 'en' });
    brain.send({ context: null, utterance: SAID, notice: null });
    await flush();
    expect(transport.runs).toHaveLength(2);
    expect((transport.last().options.systemPrompt as string[])[0]).toContain('in English');
  });
});

describe('the fixed rules for typing in a page', () => {
  it('say to click the field by its ref before typing, and how to type a project secret', () => {
    expect(FIXED_RULES).toContain('click the field by its ref, then type');
    expect(FIXED_RULES).toContain('write {{secret:PROJECT:KEY}} in the text');
  });
});

describe('what the session costs before the first word', () => {
  it('reports the context by part and each MCP tool, loaded or behind tool search', async () => {
    const { brain } = startBrain();
    expect(await brain.contextUsage()).toEqual({
      totalTokens: 4200,
      categories: [
        { name: 'System prompt', tokens: 900, kind: 'used' },
        { name: 'MCP tools', tokens: 2100, kind: 'used' },
      ],
      mcpTools: [
        { name: 'mcp__assistant__merge', serverName: 'assistant', tokens: 120, loaded: false },
        {
          name: 'mcp__assistant__read_situation',
          serverName: 'assistant',
          tokens: 90,
          loaded: true,
        },
      ],
    });
  });
});

describe('one answer, told once', () => {
  it('a message sent again with the same id is not reported or spoken twice', async () => {
    const { transport, seen } = startBrain();
    const answer = sdk({
      type: 'assistant',
      parent_tool_use_id: null,
      message: { id: 'msg_1', content: [{ type: 'text', text: 'Sim.' }] },
    });
    transport.last().output.push(answer);
    transport.last().output.push(answer);
    await flush();
    expect(seen.texts.filter((text) => text.kind === 'message')).toEqual([
      { kind: 'message', text: 'Sim.' },
    ]);
    expect(seen.texts.filter((text) => text.kind === 'sentence')).toEqual([
      { kind: 'sentence', text: 'Sim.' },
    ]);
  });

  it('a message that grows reports only what is new', async () => {
    const { transport, seen } = startBrain();
    const part = (text: string) =>
      sdk({
        type: 'assistant',
        parent_tool_use_id: null,
        message: { id: 'msg_2', content: [{ type: 'text', text }] },
      });
    transport.last().output.push(part('Abri o YouTube.'));
    transport.last().output.push(part('Abri o YouTube. Quer que eu procure algo?'));
    await flush();
    expect(seen.texts.filter((text) => text.kind === 'message').map((text) => text.text)).toEqual([
      'Abri o YouTube.',
      ' Quer que eu procure algo?',
    ]);
  });
});

describe('the browsers', () => {
  it('the rules say which browser to prefer when both exist', () => {
    expect(FIXED_RULES).toContain(
      'When both browsers exist, use the person’s Chrome (claude-in-chrome) for what needs their logins, and Playwright for what should run isolated.',
    );
  });
});
