import type {
  AccountTools,
  AssistantBrainOptions,
  AssistantMcpServer,
  AssistantTurn,
  Persona,
} from '@crowd-control/assistant-brain';
import type { BrainEvent, BrainTurn } from '@crowd-control/assistant-runtime';
import { type ProposalItem, ROOT_ASSISTANT_ID, type UserUtterance } from '@crowd-control/protocol';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { type BrainAdapterOptions, createBrainAdapter, RELEASED } from './brain-adapter.ts';

const SAID: UserUtterance = {
  id: 'u1',
  source: 'microphone',
  text: 'como estão os projetos?',
  capturedAt: '2026-11-28T12:00:00.000Z',
  overlapsAssistantSpeech: false,
};

function turn(overrides: Partial<BrainTurn> = {}): BrainTurn {
  return {
    turnId: 'turn-1',
    text: SAID.text,
    name: 'Case',
    model: 'sonnet',
    persona: { prompt: 'Fala curta.', honesty: 90, humor: 75 },
    ...overrides,
  };
}

function item(id: string, state: ProposalItem['state']): ProposalItem {
  return {
    id,
    assistantId: ROOT_ASSISTANT_ID,
    toolName: 'mcp__assistant__merge',
    gateClass: 'authorize',
    payload: {},
    payloadDigest: 'x'.repeat(64),
    summary: `Mesclar ${id}: {"pullRequest":"#4821","tabId":296160542}`,
    spoken: `Mesclar ${id}`,
    state,
    proposedAt: '2026-11-28T12:00:00.000Z',
    shownAt: null,
    readOutEndedAt: null,
    expiresAt: '2026-11-28T12:10:00.000Z',
    ceilingAt: '2026-11-28T12:10:00.000Z',
    replaces: null,
    setting: null,
    undo: false,
  };
}

interface FakeBrain {
  options: AssistantBrainOptions;
  sent: AssistantTurn[];
  personas: Persona[];
  models: string[];
  accounts: AccountTools[];
  cancels: number;
  closes: number;
  efforts: (string | null)[];
}

function harness(overrides: Partial<BrainAdapterOptions> = {}) {
  const brains: FakeBrain[] = [];
  const events: BrainEvent[] = [];
  const items: ProposalItem[] = [];
  const started: string[] = [];
  const context = { text: 'Memória:\n- canal de deploy' };
  const state = {
    configDirectory: '/accounts/work' as string | null,
    session: null as string | null,
  };
  const adapter = createBrainAdapter({
    createBrain: (options) => {
      const fake: FakeBrain = {
        options,
        sent: [],
        personas: [],
        models: [],
        accounts: [],
        cancels: 0,
        closes: 0,
        efforts: [],
      };
      brains.push(fake);
      return {
        send: (sent) => fake.sent.push(sent),
        contextUsage: () => Promise.resolve({ totalTokens: 0, categories: [], mcpTools: [] }),
        cancel: () => {
          fake.cancels += 1;
          return Promise.resolve();
        },
        changeModel: (model) => {
          fake.models.push(model);
          return Promise.resolve();
        },
        changeEffort: (effort) => {
          fake.efforts.push(effort);
          return Promise.resolve();
        },
        changePersona: (persona) => fake.personas.push(persona),
        changeAccount: (account) => fake.accounts.push(account),
        close: () => {
          fake.closes += 1;
        },
      };
    },
    home: () => '/home/dev/assistant',
    gate: {
      startTurn: () => undefined,
      screen: () => Promise.reject(new Error('unused')),
      setConnectorTools: () => undefined,
      items: () => items,
    },
    toolServer: { type: 'http', url: 'http://tools' },
    configDirectory: () => state.configDirectory,
    connectorsFor: (directory) => {
      const connectors: Record<string, AssistantMcpServer> = {};
      if (directory === '/accounts/personal') {
        connectors['claude.ai Gmail'] = { type: 'claudeai-proxy', url: 'https://g', id: 'g' };
      }
      return Promise.resolve(connectors);
    },
    context: () => Promise.resolve(context.text),
    storedSession: () => state.session,
    sessionStarted: (id) => {
      state.session = id;
      started.push(id);
    },
    utteranceFor: (text) => (text === SAID.text ? SAID : null),
    noticeFor: () => Promise.resolve(null),
    waitsForYou: () => items.some((each) => each.state === 'proposed'),
    ...overrides,
  });
  adapter.listen((event) => events.push(event));
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  return { adapter, brains, events, items, started, state, settle, context };
}

describe('the real brain behind the runtime port', () => {
  it('starts one session in the home, on the account in use, with the persona and the model', async () => {
    const { adapter, brains, settle } = harness();
    adapter.send(turn());
    await settle();
    const { options } = brains[0]!;
    expect(options).toMatchObject({
      dataDirectory: '/home/dev/assistant',
      configDirectory: '/accounts/work',
      model: 'sonnet',
      persona: { name: 'Case', text: 'Fala curta.', traits: { honestidade: 90, humor: 75 } },
      mcpServers: { assistant: { type: 'http', url: 'http://tools' } },
      resume: null,
    });
    expect(brains[0]!.sent[0]).toMatchObject({ utterance: SAID, notice: null, typed: null });
  });

  it('the pasted images go to the model as images of the turn, read from their files', async () => {
    const { adapter, brains } = harness();
    const path = join(mkdtempSync(join(tmpdir(), 'turn-images-')), 'a.png');
    writeFileSync(path, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    adapter.send(turn({ images: [{ path, mediaType: 'image/png' }] }));
    await vi.waitFor(() => {
      expect(brains[0]?.sent[0]).toMatchObject({
        utterance: SAID,
        images: [{ mediaType: 'image/png', base64: 'iVBORw==' }],
      });
    });
  });

  it('a pasted image whose file is gone fails the turn instead of sending it without the image', async () => {
    const { adapter, brains, events } = harness();
    adapter.send(turn({ images: [{ path: '/nowhere/a.png', mediaType: 'image/png' }] }));
    await vi.waitFor(() => {
      expect(events.at(-1)).toMatchObject({ kind: 'failed', turnId: 'turn-1' });
    });
    expect(brains[0]?.sent ?? []).toEqual([]);
  });

  it('the situation of the projects is never pushed; the context goes first and again only when it changed', async () => {
    const { adapter, brains, settle, context } = harness();
    adapter.send(turn());
    adapter.send(turn({ turnId: 'turn-2' }));
    await settle();
    expect(brains[0]!.sent[0]!.context).toBe('Memória:\n- canal de deploy');
    expect(brains[0]!.sent[1]!.context).toBeNull();
    expect(JSON.stringify(brains[0]!.sent)).not.toContain('Situação');
    context.text = 'Memória:\n- canal de deploy\n- reunião às 10h';
    adapter.send(turn({ turnId: 'turn-3' }));
    await settle();
    expect(brains[0]!.sent[2]!.context).toContain('reunião às 10h');
    expect(brains).toHaveLength(1);
  });

  it('warming starts the session before the first turn, once, with no turn sent', async () => {
    const { adapter, brains, settle } = harness();
    await adapter.warm({
      name: 'Case',
      model: 'sonnet',
      persona: { prompt: 'Fala curta.', honesty: 90, humor: 75 },
    });
    await adapter.warm({
      name: 'Case',
      model: 'sonnet',
      persona: { prompt: 'Fala curta.', honesty: 90, humor: 75 },
    });
    expect(brains).toHaveLength(1);
    expect(brains[0]!.sent).toEqual([]);
    adapter.send(turn());
    await settle();
    expect(brains).toHaveLength(1);
    expect(brains[0]!.personas).toEqual([]);
    adapter.release();
    await adapter.warm({
      name: 'Case',
      model: 'sonnet',
      persona: { prompt: 'x', honesty: 1, humor: 1 },
    });
    expect(brains).toHaveLength(1);
  });

  it('a tool that runs during a turn tells the runtime that turn acted', async () => {
    const { adapter, brains, events, settle } = harness();
    adapter.send(turn({ turnId: 'turn-7' }));
    await settle();
    brains[0]!.options.afterTool?.({ toolName: 'Read', input: {} }, {});
    expect(events).toContainEqual({ kind: 'acted', turnId: 'turn-7' });
  });

  it('is busy from a turn sent until the turn ends', async () => {
    const { adapter, brains, settle } = harness();
    expect(adapter.busy()).toBe(false);
    adapter.send(turn());
    expect(adapter.busy()).toBe(true);
    await settle();
    expect(adapter.busy()).toBe(true);
    brains[0]!.options.handlers.onTurnEnd({
      isError: false,
      durationMs: 1,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
      costUsd: 0,
    });
    expect(adapter.busy()).toBe(false);
  });

  it('hands each closed sentence over as a piece of the turn, then says if it waits for you', async () => {
    const { adapter, brains, events, items, settle } = harness();
    adapter.send(turn());
    await settle();
    const { handlers } = brains[0]!.options;
    handlers.onText({ kind: 'delta', text: 'O build' });
    handlers.onText({ kind: 'sentence', text: 'O build passou.' });
    handlers.onText({ kind: 'sentence', text: 'Quer que eu mescle?' });
    items.push(item('item-1', 'proposed'));
    handlers.onTurnEnd({
      isError: false,
      durationMs: 1,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
      costUsd: 0,
    });
    expect(events).toEqual([
      { kind: 'piece', turnId: 'turn-1', text: 'O build passou.' },
      { kind: 'piece', turnId: 'turn-1', text: ' Quer que eu mescle?' },
      { kind: 'piece', turnId: 'turn-1', text: ' Espera sua autorização: Mesclar item-1.' },
      { kind: 'done', turnId: 'turn-1', waitsForYou: true },
    ]);
  });

  it('the result of each turn, with its tokens and cost, is reported to whoever asked', async () => {
    const reported: unknown[] = [];
    const { adapter, brains, settle } = harness({ turnEnded: (result) => reported.push(result) });
    adapter.send(turn());
    await settle();
    const result = {
      isError: false,
      durationMs: 900,
      inputTokens: 1200,
      outputTokens: 80,
      cacheReadTokens: 30_000,
      cacheCreationTokens: 0,
      costUsd: 0.012,
    };
    brains[0]!.options.handlers.onTurnEnd(result);
    expect(reported).toEqual([result]);
  });

  it('an item that already waited before the turn is not read out again', async () => {
    const { adapter, brains, events, items, settle } = harness();
    items.push(item('old', 'proposed'));
    adapter.send(turn());
    await settle();
    brains[0]!.options.handlers.onTurnEnd({
      isError: false,
      durationMs: 1,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
      costUsd: 0,
    });
    expect(events).toEqual([{ kind: 'done', turnId: 'turn-1', waitsForYou: true }]);
  });

  it('interrupt cancels the turn it names, and a failure fails that turn', async () => {
    const { adapter, brains, events, settle } = harness();
    adapter.send(turn());
    await settle();
    adapter.interrupt('another');
    adapter.interrupt('turn-1');
    expect(brains[0]!.cancels).toBe(1);
    brains[0]!.options.handlers.onFailed('limite atingido');
    expect(events).toEqual([{ kind: 'failed', turnId: 'turn-1', reason: 'limite atingido' }]);
    brains[0]!.options.handlers.onFailed('de novo');
    expect(events).toHaveLength(1);
  });

  it('keeps the conversation id, and resumes it in a new session', async () => {
    const { adapter, brains, started, state, settle } = harness();
    adapter.send(turn());
    await settle();
    const { handlers } = brains[0]!.options;
    handlers.onInit({ sessionId: 'claude-7', model: 'm', tools: [], mcpServers: [] });
    handlers.onInit({ sessionId: 'claude-7', model: 'm', tools: [], mcpServers: [] });
    expect(started).toEqual(['claude-7']);
    handlers.onClosed();
    adapter.send(turn({ turnId: 'turn-2' }));
    await settle();
    expect(brains[1]!.options.resume).toBe('claude-7');
    expect(state.session).toBe('claude-7');
  });

  it('in English the held item is announced in English, and the session answers in English', async () => {
    const language = { now: 'en' as 'en' | 'pt-BR' };
    const { adapter, brains, events, items, settle } = harness({
      session: {
        effort: () => null,
        knownModels: () => null,
        modelsListed: () => undefined,
        warn: () => undefined,
        rewriteInput: () => Promise.resolve({ kind: 'unchanged' }),
        afterTool: () => undefined,
        answerLanguage: () => language.now,
      },
    });
    adapter.send(turn());
    await settle();
    expect(brains[0]!.options.persona.answerLanguage).toBe('en');
    items.push({ ...item('item-1', 'proposed'), spoken: 'Merge a change request' });
    brains[0]!.options.handlers.onTurnEnd({
      isError: false,
      durationMs: 1,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
      costUsd: 0,
    });
    expect(events).toContainEqual({
      kind: 'piece',
      turnId: 'turn-1',
      text: 'Waiting for your approval: Merge a change request.',
    });
    language.now = 'pt-BR';
    adapter.send(turn({ turnId: 'turn-2' }));
    await settle();
    expect(brains[0]!.personas.at(-1)?.answerLanguage).toBe('pt-BR');
  });

  it('the effort starts the session and a change reaches it, and the models are reported', async () => {
    const chosen = { effort: 'high' as 'high' | 'low' | null };
    const listed: unknown[] = [];
    const warnings: string[] = [];
    const known = [
      { id: 'sonnet', label: 'Sonnet', resolved: null, effortLevels: ['high' as const] },
    ];
    const { adapter, brains, settle } = harness({
      session: {
        effort: () => chosen.effort,
        knownModels: () => known,
        modelsListed: (models) => listed.push(models),
        warn: (text) => warnings.push(text),
        rewriteInput: () => Promise.resolve({ kind: 'unchanged' }),
        afterTool: () => undefined,
      },
    });
    adapter.send(turn());
    await settle();
    expect(brains[0]!.options).toMatchObject({ effort: 'high', knownModels: known });
    chosen.effort = 'low';
    adapter.send(turn({ turnId: 'turn-2' }));
    await settle();
    expect(brains[0]!.efforts).toEqual(['low']);
    brains[0]!.options.handlers.onModels?.(known);
    brains[0]!.options.handlers.onWarning?.('não aceita');
    expect(listed).toEqual([known]);
    expect(warnings).toEqual(['não aceita']);
  });

  it('a new persona, a new model and a new account reach the running session', async () => {
    const { adapter, brains, state, settle } = harness();
    adapter.send(turn());
    await settle();
    state.configDirectory = '/accounts/personal';
    adapter.send(turn({ turnId: 'turn-2', name: 'Outro', model: 'opus' }));
    await settle();
    expect(brains[0]!.personas.map((persona) => persona.name)).toEqual(['Outro']);
    expect(brains[0]!.models).toEqual(['opus']);
    expect(brains[0]!.accounts).toEqual([
      {
        configDirectory: '/accounts/personal',
        mcpServers: {
          'claude.ai Gmail': { type: 'claudeai-proxy', url: 'https://g', id: 'g' },
          assistant: { type: 'http', url: 'http://tools' },
        },
        chrome: false,
      },
    ]);
  });

  it('a change of the allowed connectors restarts the session on the next turn, with the new list', async () => {
    let allowed = '["gmail"]';
    const { adapter, brains, settle } = harness({ allowedServers: () => allowed });
    adapter.send(turn());
    await settle();
    adapter.send(turn({ turnId: 'turn-2' }));
    await settle();
    expect(brains[0]!.accounts).toEqual([]);
    allowed = '[]';
    adapter.send(turn({ turnId: 'turn-3' }));
    await settle();
    expect(brains[0]!.accounts).toHaveLength(1);
  });

  it('words with no utterance heard go as a written request, so no relay is free', async () => {
    const { adapter, brains, settle } = harness();
    adapter.send(turn({ text: 'digitado' }));
    await settle();
    expect(brains[0]!.sent[0]).toMatchObject({
      utterance: null,
      notice: 'A pessoa pediu, por escrito: "digitado"',
      typed: 'digitado',
    });
  });

  it('the decision the person just spoke goes with the turn', async () => {
    const { adapter, brains, settle } = harness({
      noticeFor: () => Promise.resolve('A pessoa autorizou o item item-1.'),
    });
    adapter.send(turn());
    await settle();
    expect(brains[0]!.sent[0]!.notice).toBe('A pessoa autorizou o item item-1.');
  });

  it('released to Claude Code, it closes the session and fails new turns until resumed', async () => {
    const { adapter, brains, events, settle } = harness();
    adapter.send(turn());
    await settle();
    adapter.release();
    expect(brains[0]!.closes).toBe(1);
    expect(adapter.released()).toBe(true);
    adapter.send(turn({ turnId: 'turn-2' }));
    await settle();
    expect(events).toEqual([{ kind: 'failed', turnId: 'turn-2', reason: RELEASED }]);
    adapter.resume();
    adapter.send(turn({ turnId: 'turn-3' }));
    await settle();
    expect(brains).toHaveLength(2);
    expect(brains[1]!.sent[0]!.context).toBe('Memória:\n- canal de deploy');
  });

  it('a service turn uses the last persona; with no turn before, there is nothing to say', async () => {
    const { adapter, brains, settle } = harness();
    adapter.serviceTurn('A pessoa autorizou pelo clique.');
    await settle();
    expect(brains).toHaveLength(0);
    adapter.send(turn());
    await settle();
    adapter.serviceTurn('A pessoa autorizou pelo clique.');
    await settle();
    expect(brains[0]!.sent[1]).toMatchObject({
      utterance: null,
      notice: 'A pessoa autorizou pelo clique.',
    });
    expect(adapter.lastPersona()).toEqual({ name: 'Case', prompt: 'Fala curta.' });
  });

  it('a session that cannot start fails the turn with the reason', async () => {
    const { adapter, events, settle } = harness({
      createBrain: () => {
        throw new Error('sem conta');
      },
    });
    adapter.send(turn());
    await settle();
    expect(events).toEqual([{ kind: 'failed', turnId: 'turn-1', reason: 'sem conta' }]);
  });
});
