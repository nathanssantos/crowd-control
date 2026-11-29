import {
  BUILTIN_TOOL_NAMES,
  type EffortLevel,
  type McpClaudeAIProxyServerConfig,
  type McpServerConfig,
  type ModelInfo,
  type Options,
  query,
  type Query,
  type SDKMessage,
  type SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk';
import { probeEnvironment } from '@crowd-control/account-probe';
import {
  type AfterTool,
  type BeforeGate,
  type FactsOf,
  type GatePort,
  refuseEveryPrompt,
  refuseSkillShell,
  observeEveryToolResult,
  type RewriteInput,
  screenEveryToolCall,
} from './guard.ts';
import { settledMcpServers } from './connectors.ts';
import { InputQueue } from './input-queue.ts';
import type { StartQuery } from './start-query.ts';
import { type AssistantTurn, type Persona, systemPrompt, turnText } from './prompt.ts';
import { createSentenceCutter, cutSentences } from './sentences.ts';

const GATE_HOOK_TIMEOUT_SECONDS = 60 * 2; // 120 s
const MAX_STDERR_CHARS = 4_000;
const TOOL_SEARCH = 'ToolSearch';
const TOOL_SEARCH_VARIABLE = 'ENABLE_TOOL_SEARCH';

export type AssistantMcpServer = McpServerConfig | McpClaudeAIProxyServerConfig;

export interface AccountTools {
  configDirectory: string | null;
  mcpServers: Record<string, AssistantMcpServer>;
  chrome: boolean;
}

export interface SessionSettings {
  dataDirectory: string;
  configDirectory: string | null;
  model: string;
  effort?: EffortLevel | null;
  persona: Persona;
  mcpServers: Record<string, AssistantMcpServer>;
  chrome: boolean;
  gate: GatePort;
  factsOf: FactsOf | null;
  beforeGate?: BeforeGate | null;
  rewriteInput?: RewriteInput | null;
  afterTool?: AfterTool | null;
  parentEnvironment: NodeJS.ProcessEnv;
  resume: string | null;
  persistSession: boolean;
}

export function assistantSessionOptions(settings: SessionSettings): Options {
  return {
    cwd: settings.dataDirectory,
    env: {
      ...probeEnvironment(settings.parentEnvironment, settings.configDirectory),
      [TOOL_SEARCH_VARIABLE]: 'true',
    },
    model: settings.model,
    ...(settings.effort === undefined || settings.effort === null
      ? {}
      : { effort: settings.effort }),
    systemPrompt: systemPrompt(settings.persona),
    tools: [TOOL_SEARCH],
    allowedTools: [],
    disallowedTools: BUILTIN_TOOL_NAMES.filter((name) => name !== TOOL_SEARCH),
    mcpServers: settings.mcpServers as Record<string, McpServerConfig>,
    strictMcpConfig: true,
    ...(settings.chrome ? { extraArgs: { chrome: null } } : {}),
    settingSources: [],
    skills: [],
    permissionMode: 'default',
    canUseTool: refuseEveryPrompt,
    hooks: {
      PreToolUse: [
        {
          timeout: GATE_HOOK_TIMEOUT_SECONDS,
          onFailure: 'block',
          hooks: [
            screenEveryToolCall({
              gate: settings.gate,
              factsOf: settings.factsOf,
              beforeGate: settings.beforeGate ?? null,
              rewriteInput: settings.rewriteInput ?? null,
            }),
          ],
        },
      ],
      ...(settings.afterTool
        ? { PostToolUse: [{ hooks: [observeEveryToolResult(settings.afterTool)] }] }
        : {}),
      PreSkillShellCommand: [{ onFailure: 'block', hooks: [refuseSkillShell] }],
    },
    includePartialMessages: true,
    persistSession: settings.persistSession,
    ...(settings.resume === null ? {} : { resume: settings.resume }),
  };
}

export interface BrainText {
  kind: 'delta' | 'message' | 'sentence';
  text: string;
}

export interface BrainInit {
  sessionId: string;
  model: string;
  tools: string[];
  mcpServers: { name: string; status: string; source: string | null }[];
}

export interface BrainTurnResult {
  isError: boolean;
  durationMs: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  costUsd: number;
}

export interface BrainHandlers {
  onText(text: BrainText): void;
  onInit(init: BrainInit): void;
  onTurnEnd(result: BrainTurnResult): void;
  onFailed(message: string): void;
  onClosed(): void;
  onCompacted?(): void;
  onModels?(models: readonly ModelChoice[]): void;
  onWarning?(text: string): void;
}

export interface ModelChoice {
  id: string;
  label: string;
  resolved: string | null;
  effortLevels: readonly EffortLevel[];
}

function choiceOf(model: ModelInfo): ModelChoice {
  return {
    id: model.value,
    label: model.displayName,
    resolved: model.resolvedModel ?? null,
    effortLevels: model.supportsEffort === true ? (model.supportedEffortLevels ?? []) : [],
  };
}

export function acceptedEffort(
  models: readonly ModelChoice[] | null,
  model: string,
  effort: EffortLevel | null,
): EffortLevel | null {
  if (effort === null || models === null) return null;
  const choice = models.find((known) => known.id === model || known.resolved === model);
  return choice?.effortLevels.includes(effort) === true ? effort : null;
}

export interface AssistantBrainOptions {
  startQuery?: StartQuery;
  dataDirectory: string;
  configDirectory: string | null;
  model: string;
  effort?: EffortLevel | null;
  knownModels?: readonly ModelChoice[] | null;
  persona: Persona;
  mcpServers?: Record<string, AssistantMcpServer>;
  chrome?: boolean;
  gate: GatePort;
  factsOf?: FactsOf;
  beforeGate?: BeforeGate;
  rewriteInput?: RewriteInput;
  afterTool?: AfterTool;
  parentEnvironment?: NodeJS.ProcessEnv;
  resume?: string | null;
  persistSession?: boolean;
  handlers: BrainHandlers;
}

export interface ContextUsage {
  totalTokens: number;
  categories: { name: string; tokens: number; kind: string }[];
  mcpTools: { name: string; serverName: string; tokens: number; loaded: boolean }[];
}

export interface AssistantBrain {
  contextUsage: () => Promise<ContextUsage>;
  send(turn: AssistantTurn): void;
  cancel(): Promise<void>;
  changeModel(model: string): Promise<void>;
  changeEffort(effort: EffortLevel | null): Promise<void>;
  changePersona(persona: Persona): void;
  changeAccount(account: AccountTools): void;
  close(): void;
}

function userMessage(text: string): SDKUserMessage {
  return {
    type: 'user',
    message: { role: 'user', content: [{ type: 'text', text }] },
    parent_tool_use_id: null,
  };
}

function textDelta(message: Extract<SDKMessage, { type: 'stream_event' }>): string | null {
  if (message.parent_tool_use_id !== null) return null;
  const { event } = message;
  if (event.type !== 'content_block_delta' || event.delta.type !== 'text_delta') return null;
  return event.delta.text.length > 0 ? event.delta.text : null;
}

function messageText(message: Extract<SDKMessage, { type: 'assistant' }>): string | null {
  if (message.parent_tool_use_id !== null) return null;
  const text = message.message.content
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join('');
  return text.length > 0 ? text : null;
}

function turnResultOf(message: Extract<SDKMessage, { type: 'result' }>): BrainTurnResult {
  const { usage } = message;
  return {
    isError: message.is_error,
    durationMs: message.duration_ms,
    inputTokens: usage.input_tokens,
    outputTokens: usage.output_tokens,
    cacheReadTokens: usage.cache_read_input_tokens,
    cacheCreationTokens: usage.cache_creation_input_tokens,
    costUsd: message.total_cost_usd,
  };
}

export function createAssistantBrain(options: AssistantBrainOptions): AssistantBrain {
  const startQuery = options.startQuery ?? query;
  const { handlers, gate } = options;
  let persona = options.persona;
  let model = options.model;
  let wantedEffort = options.effort ?? null;
  let models: readonly ModelChoice[] | null = options.knownModels ?? null;
  let account: AccountTools = {
    configDirectory: options.configDirectory,
    mcpServers: options.mcpServers ?? {},
    chrome: options.chrome ?? false,
  };
  let sessionId = options.resume ?? null;
  const reportedText = new Map<string, string>();
  let restartPending = false;
  let turnsInFlight = 0;
  const cutter = createSentenceCutter();
  let sawDeltas = false;
  let silenced = false;
  let closed = false;
  let current = start();

  function start() {
    const input = new InputQueue<SDKUserMessage>();
    const running = startQuery({
      prompt: input,
      options: {
        ...assistantSessionOptions({
          dataDirectory: options.dataDirectory,
          configDirectory: account.configDirectory,
          model,
          effort: effortFor(model),
          persona,
          mcpServers: account.mcpServers,
          chrome: account.chrome,
          gate,
          factsOf: options.factsOf ?? null,
          beforeGate: options.beforeGate ?? null,
          rewriteInput: options.rewriteInput ?? null,
          afterTool: options.afterTool ?? null,
          parentEnvironment: options.parentEnvironment ?? process.env,
          resume: sessionId,
          persistSession: options.persistSession ?? true,
        }),
        stderr: (chunk) => {
          session.stderr = (session.stderr + chunk).slice(-MAX_STDERR_CHARS);
        },
      },
    });
    const session = { input, running, stderr: '', replaced: false };
    void consume(session);
    handConnectorToolsToTheGate(session);
    return session;
  }

  function newTextOf(message: Extract<SDKMessage, { type: 'assistant' }>): string | null {
    const text = messageText(message);
    const id = message.message.id as string | undefined;
    if (text === null || id === undefined) return text;
    const before = reportedText.get(id) ?? '';
    reportedText.set(id, text);
    const fresh = text.startsWith(before) ? text.slice(before.length) : text;
    return fresh.length > 0 ? fresh : null;
  }

  function handConnectorToolsToTheGate(session: { running: Query; replaced: boolean }): void {
    const connectors = Object.entries(account.mcpServers)
      .filter(([, server]) => server.type !== 'sdk')
      .map(([name]) => name);
    gate.setConnectorTools(connectors, []);
    if (connectors.length === 0) return;
    settledMcpServers(session.running)
      .then((servers) => {
        if (!session.replaced && !closed) gate.setConnectorTools(connectors, servers);
      })
      .catch(() => undefined);
  }

  async function consume(session: ReturnType<typeof start>): Promise<void> {
    try {
      for await (const message of session.running) handle(message);
    } catch (error) {
      if (!closed && !session.replaced) {
        const reason = error instanceof Error ? error.message : String(error);
        const detail = session.stderr.trim();
        handlers.onFailed(detail ? `${reason}\n${detail}` : reason);
      }
    } finally {
      session.input.end();
      if (!session.replaced) {
        closed = true;
        handlers.onClosed();
      }
    }
  }

  function effortFor(chosenModel: string): EffortLevel | null {
    const accepted = acceptedEffort(models, chosenModel, wantedEffort);
    if (accepted === null && wantedEffort !== null && models !== null) {
      handlers.onWarning?.(
        `The model ${chosenModel} does not accept the effort ${wantedEffort}; the model default is used.`,
      );
    }
    return accepted;
  }

  async function listModels(running: Query): Promise<void> {
    const listed = (await running.supportedModels().catch(() => null))?.map(choiceOf) ?? null;
    if (listed === null || closed) return;
    const firstList = models === null;
    models = listed;
    handlers.onModels?.(listed);
    if (firstList && wantedEffort !== null) {
      await running.applyFlagSettings({ effortLevel: effortFor(model) }).catch(() => undefined);
    }
  }

  function handle(message: SDKMessage): void {
    if (message.type === 'system' && message.subtype === 'compact_boundary') {
      handlers.onCompacted?.();
      return;
    }
    if (message.type === 'system' && message.subtype === 'init') {
      sessionId = message.session_id;
      void listModels(current.running);
      handlers.onInit({
        sessionId: message.session_id,
        model: message.model,
        tools: message.tools,
        mcpServers: message.mcp_servers.map((server) => ({
          name: server.name,
          status: server.status,
          source: server.source ?? null,
        })),
      });
      return;
    }
    if (message.type === 'stream_event') {
      const delta = textDelta(message);
      if (delta === null || silenced) return;
      sawDeltas = true;
      handlers.onText({ kind: 'delta', text: delta });
      speak(cutter.push(delta));
      return;
    }
    if (message.type === 'assistant') {
      const text = newTextOf(message);
      if (text === null || silenced) return;
      handlers.onText({ kind: 'message', text });
      speak(sawDeltas ? cutter.flush() : cutSentences(text));
      sawDeltas = false;
      return;
    }
    if (message.type === 'result') {
      turnsInFlight = Math.max(0, turnsInFlight - 1);
      if (!silenced) speak(cutter.flush());
      cutter.clear();
      sawDeltas = false;
      silenced = false;
      handlers.onTurnEnd(turnResultOf(message));
    }
  }

  function speak(sentences: readonly string[]): void {
    for (const sentence of sentences) handlers.onText({ kind: 'sentence', text: sentence });
  }

  function restart(): void {
    const previous = current;
    previous.replaced = true;
    previous.input.end();
    previous.running.close();
    current = start();
    restartPending = false;
    turnsInFlight = 0;
  }

  return {
    send(turn) {
      if (closed) return;
      if (restartPending && turnsInFlight === 0) restart();
      turnsInFlight += 1;
      gate.startTurn(turn.utterance, turn.typed ?? null);
      current.input.push(userMessage(turnText(turn)));
    },
    async contextUsage() {
      const usage = await current.running.getContextUsage();
      return {
        totalTokens: usage.totalTokens,
        categories: usage.categories.map(({ name, tokens, kind }) => ({ name, tokens, kind })),
        mcpTools: usage.mcpTools.map((tool) => ({
          name: tool.name,
          serverName: tool.serverName,
          tokens: tool.tokens,
          loaded: tool.isLoaded !== false,
        })),
      };
    },
    async cancel() {
      if (closed) return;
      cutter.clear();
      silenced = true;
      await current.running.interrupt();
    },
    async changeModel(next) {
      model = next;
      if (closed) return;
      await current.running.setModel(next);
      if (wantedEffort !== null) {
        await current.running.applyFlagSettings({ effortLevel: effortFor(next) });
      }
    },
    async changeEffort(next) {
      wantedEffort = next;
      if (!closed) await current.running.applyFlagSettings({ effortLevel: effortFor(model) });
    },
    changePersona(next) {
      persona = next;
      restartPending = true;
    },
    changeAccount(next) {
      account = next;
      restartPending = true;
    },
    close() {
      if (closed) return;
      closed = true;
      current.input.end();
      current.running.close();
    },
  };
}
