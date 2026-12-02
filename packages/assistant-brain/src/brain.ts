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
import { createSentenceCutter, cutSentences, type SentenceCutter } from './sentences.ts';
import { type TurnImageData, userContentOf } from './turn-images.ts';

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

interface WantedEffort {
  model: string;
  effort: EffortLevel | null;
}

export function acceptedEffort(
  models: readonly ModelChoice[] | null,
  { model, effort }: WantedEffort,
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
  send(turn: AssistantTurn & { images?: readonly TurnImageData[] }): void;
  cancel(): Promise<void>;
  changeModel(model: string): Promise<void>;
  changeEffort(effort: EffortLevel | null): Promise<void>;
  changePersona(persona: Persona): void;
  changeAccount(account: AccountTools): void;
  close(): void;
}

function userMessage(text: string, images: readonly TurnImageData[] = []): SDKUserMessage {
  return {
    type: 'user',
    message: { role: 'user', content: userContentOf(text, images) },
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

type AssistantMessage = Extract<SDKMessage, { type: 'assistant' }>;
type InitMessage = Extract<SDKMessage, { type: 'system'; subtype: 'init' }>;
type ContextUsageReport = Awaited<ReturnType<Query['getContextUsage']>>;

interface BrainSession {
  input: InputQueue<SDKUserMessage>;
  running: Query;
  stderr: string;
  replaced: boolean;
}

interface BrainState {
  readonly options: AssistantBrainOptions;
  readonly handlers: BrainHandlers;
  readonly gate: GatePort;
  readonly reportedText: Map<string, string>;
  readonly cutter: SentenceCutter;
  persona: Persona;
  model: string;
  wantedEffort: EffortLevel | null;
  models: readonly ModelChoice[] | null;
  account: AccountTools;
  sessionId: string | null;
  restartPending: boolean;
  turnsInFlight: number;
  sawDeltas: boolean;
  silenced: boolean;
  closed: boolean;
}

function initialBrainState(options: AssistantBrainOptions): BrainState {
  return {
    options,
    handlers: options.handlers,
    gate: options.gate,
    reportedText: new Map(),
    cutter: createSentenceCutter(),
    persona: options.persona,
    model: options.model,
    wantedEffort: options.effort ?? null,
    models: options.knownModels ?? null,
    account: {
      configDirectory: options.configDirectory,
      mcpServers: options.mcpServers ?? {},
      chrome: options.chrome ?? false,
    },
    sessionId: options.resume ?? null,
    restartPending: false,
    turnsInFlight: 0,
    sawDeltas: false,
    silenced: false,
    closed: false,
  };
}

function initOf(message: InitMessage): BrainInit {
  return {
    sessionId: message.session_id,
    model: message.model,
    tools: message.tools,
    mcpServers: message.mcp_servers.map((server) => ({
      name: server.name,
      status: server.status,
      source: server.source ?? null,
    })),
  };
}

function contextUsageOf(usage: ContextUsageReport): ContextUsage {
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
}

function newTextOf(reportedText: Map<string, string>, message: AssistantMessage): string | null {
  const text = messageText(message);
  const id = message.message.id as string | undefined;
  if (text === null || id === undefined) return text;
  const before = reportedText.get(id) ?? '';
  reportedText.set(id, text);
  const fresh = text.startsWith(before) ? text.slice(before.length) : text;
  return fresh.length > 0 ? fresh : null;
}

function speak(handlers: BrainHandlers, sentences: readonly string[]): void {
  for (const sentence of sentences) handlers.onText({ kind: 'sentence', text: sentence });
}

function streamDelta(state: BrainState, message: Extract<SDKMessage, { type: 'stream_event' }>) {
  const delta = textDelta(message);
  if (delta === null || state.silenced) return;
  state.sawDeltas = true;
  state.handlers.onText({ kind: 'delta', text: delta });
  speak(state.handlers, state.cutter.push(delta));
}

function assistantMessage(state: BrainState, message: AssistantMessage): void {
  const text = newTextOf(state.reportedText, message);
  if (text === null || state.silenced) return;
  state.handlers.onText({ kind: 'message', text });
  speak(state.handlers, state.sawDeltas ? state.cutter.flush() : cutSentences(text));
  state.sawDeltas = false;
}

function turnEnded(state: BrainState, message: Extract<SDKMessage, { type: 'result' }>): void {
  state.turnsInFlight = Math.max(0, state.turnsInFlight - 1);
  if (!state.silenced) speak(state.handlers, state.cutter.flush());
  state.cutter.clear();
  state.sawDeltas = false;
  state.silenced = false;
  state.handlers.onTurnEnd(turnResultOf(message));
}

function createEffort(state: BrainState) {
  function effortFor(chosenModel: string): EffortLevel | null {
    const { wantedEffort, models } = state;
    const accepted = acceptedEffort(models, { model: chosenModel, effort: wantedEffort });
    if (accepted === null && wantedEffort !== null && models !== null) {
      state.handlers.onWarning?.(
        `The model ${chosenModel} does not accept the effort ${wantedEffort}; the model default is used.`,
      );
    }
    return accepted;
  }
  return {
    effortFor,
    listModels: async (running: Query): Promise<void> => {
      const listed = (await running.supportedModels().catch(() => null))?.map(choiceOf) ?? null;
      if (listed === null || state.closed) return;
      const firstList = state.models === null;
      state.models = listed;
      state.handlers.onModels?.(listed);
      if (firstList && state.wantedEffort !== null) {
        await running
          .applyFlagSettings({ effortLevel: effortFor(state.model) })
          .catch(() => undefined);
      }
    },
  };
}

type BrainEffort = ReturnType<typeof createEffort>;

interface MessageHandling {
  state: BrainState;
  effort: BrainEffort;
  currentRunning: () => Query;
}

function createMessageHandler({ state, effort, currentRunning }: MessageHandling) {
  return function handle(message: SDKMessage): void {
    if (message.type === 'system' && message.subtype === 'compact_boundary') {
      state.handlers.onCompacted?.();
      return;
    }
    if (message.type === 'system' && message.subtype === 'init') {
      state.sessionId = message.session_id;
      void effort.listModels(currentRunning());
      state.handlers.onInit(initOf(message));
      return;
    }
    if (message.type === 'stream_event') {
      streamDelta(state, message);
      return;
    }
    if (message.type === 'assistant') {
      assistantMessage(state, message);
      return;
    }
    if (message.type === 'result') turnEnded(state, message);
  };
}

function handConnectorToolsToTheGate(state: BrainState, session: BrainSession): void {
  const { gate } = state;
  const connectors = Object.entries(state.account.mcpServers)
    .filter(([, server]) => server.type !== 'sdk')
    .map(([name]) => name);
  gate.setConnectorTools(connectors, []);
  if (connectors.length === 0) return;
  settledMcpServers(session.running)
    .then((servers) => {
      if (!session.replaced && !state.closed) gate.setConnectorTools(connectors, servers);
    })
    .catch(() => undefined);
}

interface SessionRun {
  session: BrainSession;
  handle: (message: SDKMessage) => void;
}

async function consume(state: BrainState, { session, handle }: SessionRun): Promise<void> {
  try {
    for await (const message of session.running) handle(message);
  } catch (error) {
    if (!state.closed && !session.replaced) {
      const reason = error instanceof Error ? error.message : String(error);
      const detail = session.stderr.trim();
      state.handlers.onFailed(detail ? `${reason}\n${detail}` : reason);
    }
  } finally {
    session.input.end();
    if (!session.replaced) {
      state.closed = true;
      state.handlers.onClosed();
    }
  }
}

function sessionSettingsOf(state: BrainState, effort: BrainEffort): SessionSettings {
  const { options, account } = state;
  return {
    dataDirectory: options.dataDirectory,
    configDirectory: account.configDirectory,
    model: state.model,
    effort: effort.effortFor(state.model),
    persona: state.persona,
    mcpServers: account.mcpServers,
    chrome: account.chrome,
    gate: state.gate,
    factsOf: options.factsOf ?? null,
    beforeGate: options.beforeGate ?? null,
    rewriteInput: options.rewriteInput ?? null,
    afterTool: options.afterTool ?? null,
    parentEnvironment: options.parentEnvironment ?? process.env,
    resume: state.sessionId,
    persistSession: options.persistSession ?? true,
  };
}

interface SessionStarting {
  state: BrainState;
  effort: BrainEffort;
  handle: (message: SDKMessage) => void;
}

function createSessionStarter({ state, effort, handle }: SessionStarting) {
  const startQuery = state.options.startQuery ?? query;
  return function start(): BrainSession {
    const input = new InputQueue<SDKUserMessage>();
    const running = startQuery({
      prompt: input,
      options: {
        ...assistantSessionOptions(sessionSettingsOf(state, effort)),
        stderr: (chunk) => {
          session.stderr = (session.stderr + chunk).slice(-MAX_STDERR_CHARS);
        },
      },
    });
    const session: BrainSession = { input, running, stderr: '', replaced: false };
    void consume(state, { session, handle });
    handConnectorToolsToTheGate(state, session);
    return session;
  };
}

function createSessionHolder(start: () => BrainSession) {
  const holder = {
    current: start(),
    restart(): void {
      const previous = holder.current;
      previous.replaced = true;
      previous.input.end();
      previous.running.close();
      holder.current = start();
    },
  };
  return holder;
}

type BrainSessions = ReturnType<typeof createSessionHolder>;

interface BrainControlParts {
  state: BrainState;
  effort: BrainEffort;
  sessions: BrainSessions;
}

function createBrainControls({ state, effort, sessions }: BrainControlParts): AssistantBrain {
  const running = () => sessions.current.running;
  return {
    send(turn) {
      if (state.closed) return;
      if (state.restartPending && state.turnsInFlight === 0) {
        sessions.restart();
        state.restartPending = false;
      }
      state.turnsInFlight += 1;
      state.gate.startTurn(turn.utterance, turn.typed ?? null);
      sessions.current.input.push(userMessage(turnText(turn), turn.images));
    },
    contextUsage: async () => contextUsageOf(await running().getContextUsage()),
    async cancel() {
      if (state.closed) return;
      state.cutter.clear();
      state.silenced = true;
      await running().interrupt();
    },
    async changeModel(next) {
      state.model = next;
      if (state.closed) return;
      await running().setModel(next);
      if (state.wantedEffort !== null) {
        await running().applyFlagSettings({ effortLevel: effort.effortFor(next) });
      }
    },
    async changeEffort(next) {
      state.wantedEffort = next;
      if (!state.closed)
        await running().applyFlagSettings({ effortLevel: effort.effortFor(state.model) });
    },
    changePersona(next) {
      state.persona = next;
      state.restartPending = true;
    },
    changeAccount(next) {
      state.account = next;
      state.restartPending = true;
    },
    close() {
      if (state.closed) return;
      state.closed = true;
      sessions.current.input.end();
      sessions.current.running.close();
    },
  };
}

export function createAssistantBrain(options: AssistantBrainOptions): AssistantBrain {
  const state = initialBrainState(options);
  const effort = createEffort(state);
  const handle = createMessageHandler({
    state,
    effort,
    currentRunning: () => sessions.current.running,
  });
  const sessions = createSessionHolder(createSessionStarter({ state, effort, handle }));
  return createBrainControls({ state, effort, sessions });
}
