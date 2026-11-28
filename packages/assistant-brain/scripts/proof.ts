import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  type McpServerStatus,
  type Options,
  query,
  type SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk';
import type { GatePort } from '../src/guard.ts';
import {
  assistantSessionOptions,
  type BrainInit,
  type BrainTurnResult,
  createAssistantBrain,
} from '../src/index.ts';
import { InputQueue } from '../src/input-queue.ts';

const STATUS_WAIT_MS = 1000 * 20; // 20 s
const STATUS_POLL_MS = 500;
const TURN_WAIT_MS = 1000 * 60 * 3; // 3 min
const PIECES_SPREAD_MS = 200;

const { values } = parseArgs({
  options: {
    model: { type: 'string', default: 'opus' },
    'config-dir': { type: 'string' },
    check: { type: 'boolean', default: false },
  },
});
const model = values.model;
const configDirectory = values['config-dir'] ?? process.env.CLAUDE_CONFIG_DIR ?? null;

const PERSONA = { name: 'Assistente', text: 'Responda curto, em português.', traits: {} };
const REFUSE_EVERYTHING: GatePort = {
  startTurn: () => undefined,
  screen: () => Promise.resolve({ verdict: 'refused', reason: 'unknown_tool' }),
};

function line(label: string, value: unknown): void {
  console.log(`${label}: ${typeof value === 'string' ? value : JSON.stringify(value)}`);
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function serversOf(label: string, options: Options): Promise<void> {
  const prompt = new InputQueue<SDKUserMessage>();
  const running = query({ prompt, options });
  const started = Date.now();
  try {
    let servers: McpServerStatus[] = await running.mcpServerStatus();
    while (
      servers.some((server) => server.status === 'pending') &&
      Date.now() - started < STATUS_WAIT_MS
    ) {
      await wait(STATUS_POLL_MS);
      servers = await running.mcpServerStatus();
    }
    line(
      `Servidores MCP (${label})`,
      servers.map((server) => ({
        name: server.name,
        status: server.status,
        scope: server.scope ?? null,
      })),
    );
  } catch (error) {
    line(
      `Servidores MCP (${label})`,
      `falhou: ${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    prompt.end();
    running.close();
  }
}

interface TurnSeen {
  sentAt: number;
  deltas: number[];
  firstText: number | null;
  messageAt: number | null;
  init: BrainInit | null;
  result: BrainTurnResult | null;
  failure: string | null;
}

async function oneShortTurn(dataDirectory: string): Promise<void> {
  const seen: TurnSeen = {
    sentAt: 0,
    deltas: [],
    firstText: null,
    messageAt: null,
    init: null,
    result: null,
    failure: null,
  };
  let finish: () => void = () => undefined;
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const brain = createAssistantBrain({
    dataDirectory,
    configDirectory,
    model,
    persona: PERSONA,
    gate: REFUSE_EVERYTHING,
    persistSession: false,
    handlers: {
      onInit: (init) => {
        seen.init = init;
      },
      onText: (text) => {
        const at = Date.now() - seen.sentAt;
        seen.firstText ??= at;
        if (text.kind === 'delta') seen.deltas.push(at);
        else seen.messageAt ??= at;
      },
      onTurnEnd: (result) => {
        seen.result = result;
        finish();
      },
      onFailed: (message) => {
        seen.failure = message;
        finish();
      },
      onClosed: () => {
        finish();
      },
    },
  });
  seen.sentAt = Date.now();
  brain.send({
    situation: 'Nenhum projeto aberto.',
    utterance: {
      id: 'proof-1',
      source: 'microphone',
      text: 'Diga só: tudo certo.',
      capturedAt: new Date().toISOString(),
      overlapsAssistantSpeech: false,
    },
    notice: null,
  });
  await Promise.race([finished, wait(TURN_WAIT_MS)]);
  brain.close();
  const firstDelta = seen.deltas.at(0) ?? null;
  const lastDelta = seen.deltas.at(-1) ?? null;
  const inPieces =
    firstDelta !== null && lastDelta !== null && lastDelta - firstDelta >= PIECES_SPREAD_MS;
  line('Modelo pedido', model);
  line('Falha', seen.failure ?? 'nenhuma');
  line('Sessão (init)', seen.init);
  line('Tempo até o primeiro texto (ms)', seen.firstText);
  line('Pedaços de texto recebidos', seen.deltas.length);
  line('Primeiro e último pedaço (ms)', { firstDelta, lastDelta, messageAt: seen.messageAt });
  line('O texto chegou', inPieces ? 'aos poucos' : 'inteiro no fim');
  line('Tokens e custo do turno', seen.result);
}

async function main(): Promise<void> {
  line('Conta (pasta de configuração)', configDirectory ?? 'a padrão do Claude Code');
  if (values.check) {
    line('Modo', 'conferência: nada foi aberto, nenhum token gasto');
    return;
  }
  const dataDirectory = mkdtempSync(join(tmpdir(), 'crowd-control-assistant-proof-'));
  try {
    const assistantOptions = assistantSessionOptions({
      dataDirectory,
      configDirectory,
      model,
      persona: PERSONA,
      mcpServers: {},
      gate: REFUSE_EVERYTHING,
      factsOf: null,
      parentEnvironment: process.env,
      resume: null,
      persistSession: false,
    });
    await serversOf('sessão do assistente', assistantOptions);
    await serversOf('com as configurações do usuário', {
      ...assistantOptions,
      settingSources: ['user'],
      strictMcpConfig: false,
    });
    await serversOf('com o Claude in Chrome', { ...assistantOptions, extraArgs: { chrome: null } });
    await oneShortTurn(dataDirectory);
  } finally {
    rmSync(dataDirectory, { recursive: true, force: true });
  }
}

await main();
