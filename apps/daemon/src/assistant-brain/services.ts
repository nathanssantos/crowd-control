import type { Brain } from '@crowd-control/assistant-runtime';
import {
  accountConfigFile,
  allowedConnectors,
  allowedUserServers,
  connectedUserServers,
  type AssistantMcpServer,
  createAssistantBrain,
  type CardWriter,
  createAssistantToolServer,
  createModelCardWriter,
  createModelOwnerCardWriter,
  type OwnerCardWriter,
  createModelAnswerSummarizer,
  createModelChecker,
  createModelJudge,
  createModelRelayCheck,
  listAccountMcpServers,
  type ModelChoice,
  readUserServerDefinitions,
  type RewriteInput,
  type UserServerDefinitions,
  type RunAssistantTool,
  SPOKEN_SUMMARY_MODEL,
  SPOKEN_SUMMARY_WAIT_MS,
  type SummarizeAnswer,
} from '@crowd-control/assistant-brain';
import {
  type AssistantGate,
  type CallFacts,
  type Checker,
  answerLanguageOf,
  createAssistantGate,
  createBrowserFacts,
  NO_FACTS,
  projectSecretsIn,
  secretPlaceholder,
  type ToolCall,
  type Judge,
  type RelayCheck,
} from '@crowd-control/assistant-gate';
import { accountForProject, accountInUse } from '@crowd-control/core';
import {
  ASSISTANT_STREAM,
  ASSISTANT_TURN_REPORT_PREFIX,
  ASSISTANT_TOOLS_PATH,
  ASSISTANT_TOOLS_SECRET_FILE,
  assistantToolId,
  type AssistantSettingKey,
  type AssistantState,
  assistantSettingsOf,
  type AssistantVoice,
  type EventEnvelope,
  type IdentityPatch,
  LOOPBACK_HOST,
  type LoopSummary,
  type OpenedTerminal,
  type PersonaView,
  PROJECT_CONVERSATION_HOOK_PATH,
  type ProjectConversation,
  type ProjectOptionsBody,
  type SecretFileMode,
  settingsWithIdentity,
  type TerminalPurpose,
  type UserUtterance,
} from '@crowd-control/protocol';
import type { PersonaChange } from '../assistant/persona-file.ts';
import type { AssistantHost } from '../assistant/assistant-host.ts';
import type { WakeDiagnosticsControl } from '../assistant/wake-diagnostics.ts';
import { assistantHomeOf, ensureAssistantHome, type RunGit, runGit } from '../assistant-home.ts';
import type { DaemonConfig } from '../config.ts';
import type { EventStore } from '../event-store.ts';
import type { LoopReader } from '../loops.ts';
import { holdsSecret, loadOrCreateSecret } from '../security.ts';
import { Refused } from '../errors.ts';
import type { WorkspaceManager } from '../workspace-manager.ts';
import { type AuthorizationFlow, createAuthorizationFlow } from './authorization.ts';
import {
  type BrainAdapter,
  createBrainAdapter,
  type CreateBrain,
  type SessionExtras,
} from './brain-adapter.ts';
import { createSyncedBrain } from './synced-brain.ts';
import { createFaceBrains, type FaceOfWindow } from './face-brains.ts';
import { draftWithImagePaths, typedWithImagePaths } from './turn-images.ts';
import {
  createTerminalBrain,
  type TerminalBrain,
  type TerminalSeen,
  terminalTarget,
} from './terminal-brain.ts';
import { transcriptPathOf, transcriptShowsTurnEnded } from './transcript-tail.ts';
import { createTypingHold, type TypingHold } from './typing-hold.ts';
import {
  conversationLanguageOf,
  TERMINAL_RULES,
  voicedSessionGuidance,
  voiceLanguageChange,
} from './terminal-prompts.ts';
import { type ClaudePresence, readClaudePresence } from '../observation/claude-presence.ts';
import { isAlive } from '../observation/machine.ts';
import { TERMINAL_HOOK_PATH } from './terminal-hook.ts';
import type { SessionGuidance } from './session-guidance.ts';
import {
  createTerminalSettings,
  RESTART_CHECK_MS,
  type SessionValues,
  type TerminalSettings,
  type TerminalSettingsOptions,
} from './terminal-settings.ts';
import type { ProjectOptionsOutcome } from './routes.ts';
import {
  type CommandChannel,
  createEventCommandChannel,
  type EventCommandChannel,
} from './command-channel.ts';
import { createHandOver, type HandOverService } from './hand-over.ts';
import {
  type AttachedProject,
  createProjectConversations,
  type ProjectConversationsOptions,
  type ProjectConversationsService,
  sameFolder,
  SESSIONS_LISTED,
} from './project-conversation.ts';
import { projectHistory } from './project-history.ts';
import { createMemory } from './memory.ts';
import { realpathSync, existsSync } from 'node:fs';
import {
  claudeMemoryIndex,
  claudeMemoryNote,
  ownerRules,
  projectWritingRules,
  writingRulesIn,
} from './claude-rules.ts';
import { createProjectCards, type ProjectFolder, projectSources } from './project-cards.ts';
import { createRulesDelivery } from './rules-delivery.ts';
import { createSessionLauncher } from './session-launcher.ts';
import type { AssistantDesktop } from './desktop.ts';
import { EMPTY_NOTICE_BOOK, mayInterrupt, nextNotices, noticeFacts } from './notice-policy.ts';
import { createProjectFiles } from './project-files.ts';
import { loadProjectEnvironment } from './secret-files.ts';
import { createSecretMask, type SecretMask } from './secret-mask.ts';
import type { AssistantBrainRoutes } from './routes.ts';
import { createToolRunner } from './tool-runner.ts';
import { createToolExecutors, type ToolExecutorDependencies } from './tools.ts';

const CLAUDE_AI_SCOPE = 'claudeai';
const PLAYWRIGHT = 'playwright';
const CHROME_NAVIGATE = 'mcp__claude-in-chrome__navigate';
const PLAYWRIGHT_NAVIGATE = 'mcp__playwright__browser_navigate';

type McpServerStatus = Awaited<ReturnType<typeof listAccountMcpServers>>[number];

export interface WarmChecker extends Checker {
  warm?: () => void;
  rest?: () => void;
  close?: () => void;
}

export interface AssistantBrainServicesOptions {
  config: Pick<DaemonConfig, 'dataDirectory' | 'port' | 'browseRoot' | 'claudeConfigDirectory'> &
    Partial<Pick<DaemonConfig, 'assistantHome'>>;
  manager: WorkspaceManager;
  store: Pick<EventStore, 'append' | 'subscribe' | 'readStream'>;
  loops: Pick<LoopReader, 'list' | 'read' | 'pause' | 'resume' | 'setMode'>;
  openTerminal: (purpose: TerminalPurpose) => Promise<OpenedTerminal>;
  host: () => Pick<AssistantHost, 'setMuted' | 'stopSpeaking'> & {
    changeIdentity: (patch: IdentityPatch) => unknown;
    conversations?: () => { folder: string };
    windowFolder?: () => string | null;
    setFolderConversation?: (folder: string, conversation: ProjectConversation | null) => void;
    voiceRefusal?: (voiceId: string) => string | null;
    saveProjectVoice?: (voice: string) => boolean;
    voice?: () => string;
    voiceOfFolder?: (folder: string | null) => string;
    persona?: () => PersonaView;
    personaText?: () => string;
    changePersona?: (change: PersonaChange) => unknown;
    voices?: () => readonly AssistantVoice[] | null;
    wakeDiagnostics?: () => WakeDiagnosticsControl | null;
  };
  now: () => Date;
  newId: () => string;
  createBrain?: CreateBrain;
  judge?: Judge;
  relay?: RelayCheck;
  checker?: WarmChecker;
  userServerDefinitions?: (configDirectory: string | null) => UserServerDefinitions;
  listMcpServers?: (configDirectory: string | null, home: string) => Promise<McpServerStatus[]>;
  toolServer?: (run: RunAssistantTool) => AssistantMcpServer;
  git?: RunGit;
  writeCard?: CardWriter;
  writeOwnerCard?: OwnerCardWriter;
  summarizeAnswer?: SummarizeAnswer;
  desktop?: () => AssistantDesktop | null;
}

export interface AssistantBrainServices {
  brain: BrainAdapter;
  brainFor: (face: FaceOfWindow) => Brain;
  flow: AuthorizationFlow;
  gate: AssistantGate;
  handOver: HandOverService;
  projects: ProjectConversationsService;
  commands: EventCommandChannel;
  routes: AssistantBrainRoutes;
  mask: SecretMask;
  warm: (shape: Parameters<BrainAdapter['warm']>[0]) => Promise<void>;
  start: () => Promise<void>;
  pause: () => void;
  stop: () => void;
}

export interface PausableChecker extends WarmChecker {
  close: () => void;
  pause: () => void;
  resume: () => void;
}

export function pausableChecker(checker: WarmChecker): PausableChecker {
  let paused = false;
  return {
    check: async (request) => {
      try {
        return await checker.check(request);
      } finally {
        if (paused) checker.rest?.();
      }
    },
    warm: () => {
      if (!paused) checker.warm?.();
    },
    rest: () => checker.rest?.(),
    close: () => checker.close?.(),
    pause: () => {
      paused = true;
      checker.rest?.();
    },
    resume: () => {
      paused = false;
    },
  };
}

const IDLE_CHECK_MS = 200;
const MODEL_COMMAND = '/model';
const EFFORT_COMMAND = '/effort';
const EXIT_COMMAND = '/exit';

const SESSION_TOOLS: ReadonlySet<string> = new Set(
  ['agent_request', 'agent_answer'].map(assistantToolId),
);
const PROJECT_TOOLS: ReadonlySet<string> = new Set(
  ['loop_pause', 'loop_resume', 'loop_set_mode', 'publish', 'merge', 'deploy'].map(assistantToolId),
);
const OPEN_SESSION_TOOL = assistantToolId('open_session');

const ASSISTANT_WARNING_PREFIX = 'assistant.warning ';

function writeAssistantWarning(text: string): void {
  process.stderr.write(`${ASSISTANT_WARNING_PREFIX}${text}\n`);
}

function withSecrets(value: unknown, values: ReadonlyMap<string, string>): unknown {
  if (typeof value === 'string') {
    return [...values].reduce(
      (text, [placeholder, secret]) => text.split(placeholder).join(secret),
      value,
    );
  }
  if (Array.isArray(value)) return value.map((inner) => withSecrets(inner, values));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [key, withSecrets(inner, values)]),
  );
}

function stringsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(stringsIn);
  if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(stringsIn);
  return [];
}

function secretValuesOfServer(config: object): string[] {
  const { env, headers } = config as {
    env?: Record<string, string>;
    headers?: Record<string, string>;
  };
  return [...Object.values(env ?? {}), ...Object.values(headers ?? {})];
}

function realPath(path: string): string {
  return existsSync(path) ? realpathSync(path) : path;
}

const FILE_TOOLS: ReadonlySet<string> = new Set(
  ['read_file', 'list_folder', 'search_files'].map(assistantToolId),
);

function lastSecretFilesIn(events: readonly EventEnvelope[]): Record<string, SecretFileMode> {
  const changed = events.findLast((event) => event.type === 'assistant.secret_files_changed');
  return changed?.type === 'assistant.secret_files_changed' ? changed.payload.secretFiles : {};
}

function lastSessionIn(events: readonly EventEnvelope[]): string | null {
  const last = events.findLast(
    (event) =>
      event.type === 'assistant.conversation_started' ||
      event.type === 'assistant.conversation_chosen',
  );
  if (last?.type === 'assistant.conversation_started') return last.payload.sessionId;
  return last?.type === 'assistant.conversation_chosen' ? last.payload.sessionId : null;
}

type AssistantSettings = ReturnType<typeof assistantSettingsOf>;
type Recorded = Parameters<EventStore['append']>[0];
type SessionLauncher = ReturnType<typeof createSessionLauncher>;

interface ServiceContext {
  options: AssistantBrainServicesOptions;
  settings: () => AssistantSettings;
  home: () => string;
  projectsFolder: () => string;
  configDirectory: () => string | null;
  claudeConfig: () => string;
  voiceInUse: () => string;
  answerLanguage: () => ReturnType<typeof answerLanguageOf>;
  settingValue: (key: AssistantSettingKey) => unknown;
  identityDeclares: (key: AssistantSettingKey) => boolean;
  mask: SecretMask;
  record: (event: Recorded) => void;
  modelCheck: () => { configDirectory: string | null; model: string; dataDirectory: string };
}

interface ConversationControl {
  open: () => boolean;
  close: () => Promise<boolean>;
}

interface ServicesState {
  sessionId: string | null;
  modelChoices: readonly ModelChoice[] | null;
  userServersInUse: string[];
  flow: AuthorizationFlow | null;
  launchSession: SessionLauncher | null;
  handOver: HandOverService | null;
  handedOverSession: string | null;
  conversation: ConversationControl;
}

interface Knowledge {
  files: ReturnType<typeof createProjectFiles>;
  memory: ReturnType<typeof createMemory>;
  cards: ReturnType<typeof createProjectCards>;
  lookup: ProjectLookup;
  delivery: ReturnType<typeof createRulesDelivery>;
}

interface ProjectLookup {
  folderOfProjectId: (projectId: string | null) => ProjectFolder | null;
  projectIdOf: (path: string) => string | null;
}

function settingReaders(
  options: AssistantBrainServicesOptions,
  { settings, voiceInUse }: { settings: () => AssistantSettings; voiceInUse: () => string },
): Pick<ServiceContext, 'settingValue' | 'identityDeclares'> {
  const identity = () => options.host().persona?.().identity ?? {};
  const settingValue = (key: AssistantSettingKey): unknown => {
    if (key === 'voice') return voiceInUse();
    if (key === 'personaText') return options.host().personaText?.() ?? null;
    if (key === 'personaTraits') {
      const view = options.host().persona?.();
      return view === undefined ? null : { honestidade: view.honesty, humor: view.humor };
    }
    const current: Record<string, unknown> = settingsWithIdentity(settings(), identity());
    return current[key];
  };
  const identityDeclares = (key: AssistantSettingKey): boolean =>
    Object.hasOwn(identity(), key) && (identity() as Record<string, unknown>)[key] !== undefined;
  return { settingValue, identityDeclares };
}

function createServiceContext(options: AssistantBrainServicesOptions): ServiceContext {
  const { manager, now, config } = options;
  const settings = () => assistantSettingsOf(manager.snapshot().settings);
  const projectsFolder = () => manager.snapshot().settings.projectsFolder ?? config.browseRoot;
  const home = () =>
    assistantHomeOf({
      chosenHome: config.assistantHome ?? settings().home,
      projectsFolder: projectsFolder(),
    });
  const configDirectory = () => accountInUse(manager.snapshot(), now())?.configDirectory ?? null;
  const mask = createSecretMask();
  const voiceInUse = () => options.host().voice?.() ?? settings().voice;
  return {
    options,
    settings,
    home,
    projectsFolder,
    configDirectory,
    claudeConfig: () => configDirectory() ?? config.claudeConfigDirectory,
    voiceInUse,
    answerLanguage: () => answerLanguageOf(settings().answerLanguage, voiceInUse()),
    ...settingReaders(options, { settings, voiceInUse }),
    mask,
    record: (event) => {
      options.store.append(mask.maskDeep(event));
    },
    modelCheck: () => ({
      configDirectory: configDirectory(),
      model: settings().model,
      dataDirectory: home(),
    }),
  };
}

function restoreRecorded({ options, settings }: ServiceContext): string | null {
  const recorded = options.store.readStream(ASSISTANT_STREAM, 0);
  const secretFilesRecorded = lastSecretFilesIn(recorded);
  if (
    Object.keys(settings().secretFiles).length === 0 &&
    Object.keys(secretFilesRecorded).length > 0
  ) {
    options.manager.updateSettings({ assistant: { secretFiles: secretFilesRecorded } });
  }
  return lastSessionIn(recorded);
}

function createGate(context: ServiceContext): { gate: AssistantGate; checker: PausableChecker } {
  const { options, modelCheck, mask } = context;
  const judge: Judge = options.judge ?? {
    decide: (items, utterance) => createModelJudge(modelCheck()).decide(items, utterance),
  };
  const relay: RelayCheck = options.relay ?? {
    isFaithfulRelay: (utterance, requestText) =>
      createModelRelayCheck(modelCheck()).isFaithfulRelay(utterance, requestText),
  };
  const checker = pausableChecker(options.checker ?? createModelChecker(modelCheck));
  const gate = createAssistantGate({
    judge,
    relay,
    checker,
    settings: { read: context.settingValue },
    record: context.record,
    now: options.now,
    newId: options.newId,
    protect: (values) => {
      mask.protect(values);
    },
  });
  return { gate, checker };
}

function createProjectLookup(
  { options }: ServiceContext,
  cards: ReturnType<typeof createProjectCards>,
): ProjectLookup {
  const { manager } = options;
  return {
    folderOfProjectId: (projectId) => {
      const registered = projectId === null ? undefined : manager.snapshot().projects[projectId];
      if (!registered) return null;
      const path = realPath(registered.path);
      return cards.projects().find((project) => realPath(project.path) === path) ?? null;
    },
    projectIdOf: (path) =>
      Object.values(manager.snapshot().projects).find(
        (project) => realPath(project.path) === realPath(path),
      )?.id ?? null,
  };
}

interface CallProjectParts {
  context: ServiceContext;
  cards: ReturnType<typeof createProjectCards>;
  lookup: ProjectLookup;
}

function projectOfSession({ context, lookup }: CallProjectParts, sessionId: string): string | null {
  const session = context.options.manager.snapshot().terminals[sessionId];
  return lookup.folderOfProjectId(session?.projectId ?? null)?.name ?? null;
}

function projectOfCall(parts: CallProjectParts, call: ToolCall): string | null {
  const input = (call.input ?? {}) as Record<string, unknown>;
  if (SESSION_TOOLS.has(call.toolName) && typeof input.sessionId === 'string') {
    return projectOfSession(parts, input.sessionId);
  }
  if (PROJECT_TOOLS.has(call.toolName) && typeof input.projectId === 'string') {
    return parts.lookup.folderOfProjectId(input.projectId)?.name ?? null;
  }
  if (call.toolName === OPEN_SESSION_TOOL && typeof input.project === 'string') {
    const name = input.project;
    return parts.cards.projects().some((project) => project.name === name) ? name : null;
  }
  return null;
}

function vocabularyOf({ context, cards, lookup }: CallProjectParts) {
  const { manager } = context.options;
  return cards.projects().map((project) => {
    const projectId = lookup.projectIdOf(project.path);
    const titles = Object.values(manager.snapshot().terminals)
      .filter((session) => projectId !== null && session.projectId === projectId)
      .flatMap((session) => session.title ?? []);
    const registered =
      projectId === null ? [] : [manager.snapshot().projects[projectId]?.name ?? ''];
    return {
      name: project.name,
      terms: [...registered, ...titles, ...projectSources(project, context.claudeConfig()).skills],
    };
  });
}

function writingRulesFor(
  { context, cards }: CallProjectParts,
  projects: readonly string[],
): string {
  const owner = ownerRules(context.claudeConfig());
  const ownerWriting = owner === null ? null : writingRulesIn(owner, 'CLAUDE.md da pessoa');
  const projectWriting = projects.flatMap((name) => {
    const folder = cards.projects().find((project) => project.name === name);
    return folder ? projectWritingRules(folder.path) : [];
  });
  return [...(ownerWriting === null ? [] : [ownerWriting]), ...projectWriting].join('\n\n');
}

function createKnowledge(context: ServiceContext): Knowledge {
  const { options, settings, mask, modelCheck } = context;
  const git = options.git ? { git: options.git } : {};
  const files = createProjectFiles({
    projectsFolder: context.projectsFolder,
    dataDirectory: options.config.dataDirectory,
    secretMode: (project) => settings().secretFiles[project] ?? 'names',
    mask,
  });
  const memory = createMemory({ home: context.home, mask: mask.mask, ...git });
  const writeCard: CardWriter =
    options.writeCard ?? ((sources) => createModelCardWriter(modelCheck())(sources));
  const writeOwnerCard: OwnerCardWriter =
    options.writeOwnerCard ?? ((sources) => createModelOwnerCardWriter(modelCheck())(sources));
  const cards = createProjectCards({
    projectsFolder: context.projectsFolder,
    home: context.home,
    writeCard,
    writeOwnerCard,
    claudeConfigDirectory: context.claudeConfig,
    ...git,
  });
  const lookup = createProjectLookup(context, cards);
  const parts: CallProjectParts = { context, cards, lookup };
  const delivery = createRulesDelivery({
    vocabulary: () => vocabularyOf(parts),
    card: (project) => cards.read(project),
    writingRules: (projects) => writingRulesFor(parts, projects),
    projectOfCall: (call) => projectOfCall(parts, call),
  });
  return { files, memory, cards, lookup, delivery };
}

type RuleSourceInput = Parameters<ToolExecutorDependencies['readRuleSource']>[0];

function readRuleSource(
  { context, knowledge }: { context: ServiceContext; knowledge: Knowledge },
  input: RuleSourceInput,
): string {
  const claudeConfig = context.claudeConfig;
  if (input.source === 'owner_rules') return ownerRules(claudeConfig()) ?? 'Não há regras gerais.';
  const folder = knowledge.cards.projects().find((project) => project.name === input.project);
  if (!folder) throw new Refused(`Não há projeto ${input.project ?? ''} na pasta dos projetos.`);
  return input.file === undefined
    ? (claudeMemoryIndex(claudeConfig(), folder.path) ?? 'O projeto não tem memória do Claude.')
    : claudeMemoryNote({ configDirectory: claudeConfig(), projectPath: folder.path }, input.file);
}

interface SecretRewrite {
  cards: ReturnType<typeof createProjectCards>;
  mask: SecretMask;
  injectedSecrets: SecretMask;
}

function rewriteWithSecrets(
  { cards, mask, injectedSecrets }: SecretRewrite,
  call: Parameters<RewriteInput>[0],
): ReturnType<RewriteInput> {
  const secrets = stringsIn(call.input).flatMap(projectSecretsIn);
  if (secrets.length === 0) return Promise.resolve({ kind: 'unchanged' });
  const values = new Map<string, string>();
  for (const secret of secrets) {
    const folder = cards.projects().find((project) => project.name === secret.project);
    const value = folder ? loadProjectEnvironment(folder.path, mask)[secret.key] : undefined;
    if (value === undefined) {
      return Promise.resolve({
        kind: 'refused',
        reason: `O projeto ${secret.project} não tem a chave ${secret.key} no arquivo .env. Nada foi digitado.`,
      });
    }
    values.set(secretPlaceholder(secret), value);
  }
  mask.protect([...values.values()]);
  injectedSecrets.protect([...values.values()]);
  return Promise.resolve({
    kind: 'rewritten',
    input: withSecrets(call.input, values) as Record<string, unknown>,
  });
}

interface SessionParts {
  context: ServiceContext;
  state: ServicesState;
  knowledge: Knowledge;
  browserFacts: ReturnType<typeof createBrowserFacts>;
}

function createSessionExtras({
  context,
  state,
  knowledge,
  browserFacts,
}: SessionParts): SessionExtras {
  const { settings, mask } = context;
  const injectedSecrets = createSecretMask();
  return {
    effort: () => settings().effort,
    knownModels: () => state.modelChoices,
    modelsListed: (models) => {
      state.modelChoices = models;
    },
    warn: writeAssistantWarning,
    rewriteInput: (call) =>
      rewriteWithSecrets({ cards: knowledge.cards, mask, injectedSecrets }, call),
    answerLanguage: context.answerLanguage,
    afterTool: (call, response) => {
      browserFacts.observe(call, response);
      if (injectedSecrets.size() === 0) return undefined;
      const covered = injectedSecrets.maskDeep(response);
      return JSON.stringify(covered) === JSON.stringify(response) ? undefined : covered;
    },
  };
}

function factsOfCall(
  { context, knowledge, browserFacts }: Omit<SessionParts, 'state'>,
  call: ToolCall,
): Promise<CallFacts> {
  const input = call.input as { path?: unknown } | null;
  const carriesSecretValue = stringsIn(call.input).some((text) => context.mask.mask(text) !== text);
  const known = { ...NO_FACTS, carriesSecretValue, ...browserFacts.factsFor(call) };
  if (!FILE_TOOLS.has(call.toolName) || typeof input?.path !== 'string') {
    return Promise.resolve(known);
  }
  const { insideProjects, secret, secretReadable } = knowledge.files.resolve(input.path);
  return Promise.resolve({ ...known, path: { insideProjects, secret, secretReadable } });
}

async function loopsByProject({
  manager,
  loops,
}: AssistantBrainServicesOptions): Promise<Record<string, LoopSummary[]>> {
  const projects = Object.values(manager.snapshot().projects);
  const listed = await Promise.all(
    projects.map(async (project) => {
      const found = await loops.list(project.path).catch(() => ({ loops: [] }));
      return [project.id, found.loops] as const;
    }),
  );
  return Object.fromEntries(listed);
}

function realBrowserOf({ settings }: ServiceContext, state: ServicesState): string | null {
  if (settings().claudeInChrome) return CHROME_NAVIGATE;
  return state.userServersInUse.includes(PLAYWRIGHT) ? PLAYWRIGHT_NAVIGATE : null;
}

function hostActions({ options }: ServiceContext) {
  return {
    changeIdentity: (patch: IdentityPatch) => {
      options.host().changeIdentity(patch);
    },
    voiceRefusal: (voiceId: string) => options.host().voiceRefusal?.(voiceId) ?? null,
    saveProjectVoice: (voice: string) => options.host().saveProjectVoice?.(voice) ?? false,
    changePersona: (change: PersonaChange) => {
      const host = options.host();
      if (host.changePersona === undefined) throw new Error('the persona file cannot change here');
      host.changePersona(change);
    },
    voices: () => options.host().voices?.() ?? null,
    wakeDiagnostics: () => options.host().wakeDiagnostics?.() ?? null,
    mute: () => {
      options.host().setMuted(true);
    },
    stopSpeaking: () => {
      options.host().stopSpeaking();
    },
  };
}

interface WiringParts {
  context: ServiceContext;
  state: ServicesState;
  knowledge: Knowledge;
  commands: EventCommandChannel;
  answerChannel: CommandChannel;
}

function createExecutors({ context, state, knowledge, commands, answerChannel }: WiringParts) {
  const { options, settings } = context;
  const { manager, now } = options;
  return createToolExecutors({
    workspace: () => manager.snapshot(),
    situation: async () => ({
      state: manager.snapshot(),
      now: now(),
      loops: await loopsByProject(options),
    }),
    projectPath: (projectId) => manager.projectPath(projectId),
    loops: options.loops,
    commands,
    answerChannel,
    updateAssistantSettings: (patch) => {
      manager.updateSettings({ assistant: { ...settings(), ...patch } });
    },
    ...hostActions(context),
    settingValue: context.settingValue,
    identityDeclares: context.identityDeclares,
    models: () => state.modelChoices,
    askYou: (what) => {
      context.record({ type: 'assistant.asked_you', payload: { what } });
    },
    memory: knowledge.memory,
    cards: knowledge.cards,
    files: knowledge.files,
    saidAt: (utteranceId) =>
      state.flow?.utteranceById(utteranceId)?.capturedAt ?? now().toISOString(),
    openSession: (input) =>
      state.launchSession === null
        ? Promise.resolve({ text: 'O serviço ainda está subindo.', isError: true })
        : state.launchSession(input),
    desktop: options.desktop ?? (() => null),
    conversation: {
      open: () => state.conversation.open(),
      close: () => state.conversation.close(),
    },
    realBrowser: () => realBrowserOf(context, state),
    readRuleSource: (input) => readRuleSource({ context, knowledge }, input),
  });
}

function createConnectorsFor(
  { options, home, settings, mask }: ServiceContext,
  state: ServicesState,
) {
  const listMcpServers =
    options.listMcpServers ??
    ((directory: string | null, folder: string) =>
      listAccountMcpServers({ configDirectory: directory, dataDirectory: folder }));
  const definitionsOf =
    options.userServerDefinitions ??
    ((folder: string | null) => readUserServerDefinitions(accountConfigFile(folder)));
  return async (directory: string | null) => {
    const servers = await listMcpServers(directory, home()).catch(() => []);
    const connected = servers
      .filter((server) => server.scope === CLAUDE_AI_SCOPE)
      .map((server) => server.name);
    const userServers = allowedUserServers(servers, {
      allowed: new Set(settings().allowedMcpServers ?? connectedUserServers(servers)),
      definitions: definitionsOf(directory),
    });
    mask.remember(Object.values(userServers).flatMap(secretValuesOfServer));
    state.userServersInUse = Object.keys(userServers);
    return {
      ...allowedConnectors(servers, new Set(settings().allowedConnectors ?? connected)),
      ...userServers,
    };
  };
}

async function serviceContextText({ memory, cards }: Knowledge): Promise<string> {
  const owner = await cards.ownerCard().catch(() => null);
  return [
    ...(owner === null ? [] : [`Regras gerais da pessoa (valem sempre):\n${owner}`]),
    `Memória (o que a pessoa pediu para lembrar):\n${memory.index()}`,
    `Cartões dos projetos:\n${cards.index()}`,
  ].join('\n\n');
}

function flowLinks(state: ServicesState) {
  return {
    utteranceFor: (text: string) => state.flow?.utteranceFor(text) ?? null,
    noticeFor: (utterance: UserUtterance) =>
      state.flow?.noticeFor(utterance) ?? Promise.resolve(null),
    waitsForYou: () => state.flow?.waitsForYou() ?? false,
  };
}

interface BrainParts extends WiringParts {
  gate: AssistantGate;
  session: SessionExtras;
  factsOf: (call: ToolCall) => Promise<CallFacts>;
  toolServer: AssistantMcpServer;
}

function createServiceBrain(parts: BrainParts): BrainAdapter {
  const { context, state, knowledge, gate, session, factsOf, toolServer } = parts;
  const { options, settings } = context;
  return createBrainAdapter({
    createBrain: options.createBrain ?? createAssistantBrain,
    home: context.home,
    gate,
    toolServer,
    configDirectory: context.configDirectory,
    chrome: () => settings().claudeInChrome,
    allowedServers: () =>
      JSON.stringify([settings().allowedConnectors, settings().allowedMcpServers]),
    connectorsFor: createConnectorsFor(context, state),
    storedSession: () => state.sessionId,
    sessionStarted: (id) => {
      state.sessionId = id;
      context.record({ type: 'assistant.conversation_started', payload: { sessionId: id } });
    },
    ...flowLinks(state),
    factsOf,
    beforeGate: knowledge.delivery.beforeGate,
    session,
    attach: (words) => knowledge.delivery.cardsFor(words),
    compacted: () => {
      knowledge.delivery.forget();
    },
    context: () => serviceContextText(knowledge),
    mask: context.mask.mask,
    turnEnded: (result) => {
      process.stderr.write(`${ASSISTANT_TURN_REPORT_PREFIX}${JSON.stringify(result)}\n`);
    },
  });
}

function handedOverTerminal(state: ServicesState): string | null {
  return state.handOver?.current()?.terminalId ?? null;
}

function sessionSettings(
  context: ServiceContext,
  links: Omit<TerminalSettingsOptions, 'recordMode'>,
): TerminalSettings {
  return createTerminalSettings({
    recordMode: (permissionMode) => {
      context.record({ type: 'assistant.terminal_seen', payload: { permissionMode } });
    },
    ...links,
  });
}

function globalSessionValues({ settings }: ServiceContext): SessionValues {
  return { model: settings().model, effort: settings().effort };
}

function createTerminalSide(
  { context, state, knowledge, commands }: WiringParts,
  gate: AssistantGate,
) {
  const terminalBrain = createTerminalBrain({
    target: () => terminalTarget(handedOverTerminal(state)),
    language: context.answerLanguage,
    commands,
    gate,
    ...flowLinks(state),
    context: () => serviceContextText(knowledge),
    attach: (words) => knowledge.delivery.cardsFor(words),
    mask: context.mask.mask,
    seen: (seen) => {
      terminalSettings.seen(seen);
    },
    presence: () => presenceOfObservedSession(context, state.handedOverSession),
  });
  const terminalSettings = sessionSettings(context, {
    settings: () => globalSessionValues(context),
    write: (patch) => {
      context.options.manager.updateSettings({ assistant: patch });
    },
    inTerminal: () => handedOverTerminal(state) !== null,
    idle: () => !terminalBrain.busy(),
    restart: () => {
      void state.conversation.close();
    },
  });
  return { terminalBrain, terminalSettings };
}

function presenceOfObservedSession(
  { options }: ServiceContext,
  sessionId: string | null,
): ClaudePresence | null {
  if (sessionId === null) return null;
  const session = options.manager.snapshot().terminals[sessionId];
  const pid = session?.pid;
  if (pid === null || pid === undefined) return null;
  return readClaudePresence({
    configDirectory: session?.configDirectory ?? options.config.claudeConfigDirectory,
    pid,
    sessionId,
  });
}

function configDirectoryOf(
  { context, lookup }: { context: ServiceContext; lookup: ProjectLookup },
  folder: string,
): string | null {
  const { manager, now } = context.options;
  const projectId = lookup.projectIdOf(folder);
  return (
    (projectId === null
      ? null
      : accountForProject(manager.snapshot(), { projectId, now: now() })?.configDirectory) ??
    context.configDirectory()
  );
}

interface ProjectEventParts {
  context: ServiceContext;
  projectSettings: TerminalSettings;
  sameFolderAsWindow: (folder: string) => boolean;
  lastProjectSession: Map<string, string>;
  reattach: (folder: string, sessionId: string | null) => Promise<unknown>;
}

function followProjectEvent(parts: ProjectEventParts, event: Recorded): void {
  const { context, projectSettings, sameFolderAsWindow, lastProjectSession } = parts;
  if (event.type === 'assistant.project_conversation_attached') {
    if (event.payload.sessionId !== null) {
      lastProjectSession.set(event.payload.folder, event.payload.sessionId);
    }
    if (sameFolderAsWindow(event.payload.folder)) projectSettings.opened();
    context.options.host().setFolderConversation?.(event.payload.folder, event.payload);
  }
  if (event.type !== 'assistant.project_conversation_detached') return;
  context.options.host().setFolderConversation?.(event.payload.folder, null);
  if (event.payload.reason === 'terminal_closed' && projectSettings.reopenAfterClose()) {
    const sessionToResume = lastProjectSession.get(event.payload.folder) ?? null;
    setTimeout(() => {
      void parts.reattach(event.payload.folder, sessionToResume).catch(() => undefined);
    }, 0).unref();
  }
}

function answerSummarizer({ options, modelCheck }: ServiceContext): SummarizeAnswer {
  return (
    options.summarizeAnswer ??
    ((request) =>
      createModelAnswerSummarizer({
        ...modelCheck(),
        model: SPOKEN_SUMMARY_MODEL,
        timeoutMs: SPOKEN_SUMMARY_WAIT_MS,
      })(request))
  );
}

function projectTerminalBrain(
  { context, commands }: Pick<WiringParts, 'context' | 'commands'>,
  links: Parameters<ProjectConversationsOptions['brainFor']>[0],
): TerminalBrain {
  return createTerminalBrain({
    target: links.target,
    commands,
    gate: { startTurn: () => undefined, items: () => [] },
    utteranceFor: () => null,
    noticeFor: () => Promise.resolve(null),
    waitsForYou: () => false,
    mask: context.mask.mask,
    seen: links.seen,
    turnIdPrefix: links.turnIdPrefix,
    presence: links.presence,
    language: context.answerLanguage,
    speech: 'final_answer',
    summarize: answerSummarizer(context),
    warn: writeAssistantWarning,
  });
}

interface ProjectWanted {
  valuesFor: (folder: string) => SessionValues;
  choose: (folder: string, patch: ProjectOptionsBody) => void;
}

function createProjectWanted(context: ServiceContext): ProjectWanted {
  const wanted = new Map<string, SessionValues>();
  const valuesFor = (folder: string): SessionValues => {
    const chosen = [...wanted].find(([key]) => sameFolder(key, folder))?.[1];
    return chosen ?? globalSessionValues(context);
  };
  return {
    valuesFor,
    choose: (folder, patch) => {
      wanted.set(folder, { ...valuesFor(folder), ...patch });
    },
  };
}

function createProjectSettings(
  { context, commands }: Pick<WiringParts, 'context' | 'commands'>,
  {
    currentProject,
    values,
  }: { currentProject: () => AttachedProject | null; values: () => SessionValues },
): TerminalSettings {
  return sessionSettings(context, {
    settings: values,
    inTerminal: () => currentProject()?.conversation.origin === 'opened',
    idle: () => !(currentProject()?.brain.busy() ?? false),
    restart: () => {
      const terminalId = currentProject()?.conversation.terminalId ?? null;
      if (terminalId === null) return;
      void commands.run({ kind: 'type_into_terminal', terminalId, text: EXIT_COMMAND });
    },
  });
}

function windowFolderOf(context: ServiceContext): string {
  const host = context.options.host();
  return host.windowFolder?.() ?? host.conversations?.().folder ?? context.home();
}

function claudeCodeFilesOfProjects({
  context,
  directoryOf,
}: {
  context: ServiceContext;
  directoryOf: (folder: string) => string | null;
}): Pick<ProjectConversationsOptions, 'history' | 'transcriptOf' | 'presenceOf'> {
  const { manager, config } = context.options;
  return {
    history: (folder) =>
      projectHistory(
        { configDirectory: directoryOf(folder) ?? config.claudeConfigDirectory, folder },
        SESSIONS_LISTED,
      ),
    transcriptOf: ({ folder, sessionId }) =>
      transcriptPathOf(
        manager.snapshot().terminals[sessionId] ?? {
          id: sessionId,
          directory: folder,
          configDirectory: directoryOf(folder),
        },
        config.claudeConfigDirectory,
      ),
    presenceOf: (place) =>
      readClaudePresence({
        ...place,
        configDirectory: place.configDirectory ?? config.claudeConfigDirectory,
      }),
  };
}

function createProjectSide(parts: WiringParts) {
  const { context, knowledge, commands } = parts;
  const { options } = context;
  const { config } = options;
  const wanted = createProjectWanted(context);
  const windowFolder = () => windowFolderOf(context);
  const sameFolderAsWindow = (folder: string) => sameFolder(folder, windowFolder());
  const directoryOf = (folder: string) =>
    configDirectoryOf({ context, lookup: knowledge.lookup }, folder);
  const projectHookSecret = loadOrCreateSecret(config.dataDirectory, ASSISTANT_TOOLS_SECRET_FILE);
  const eventParts: Omit<ProjectEventParts, 'projectSettings'> = {
    context,
    sameFolderAsWindow,
    lastProjectSession: new Map<string, string>(),
    reattach: (folder, sessionId) => projects.attach(folder, { sessionId }),
  };
  const projects = createProjectConversations({
    dataDirectory: config.dataDirectory,
    hookUrl: `http://${LOOPBACK_HOST}:${String(config.port)}${PROJECT_CONVERSATION_HOOK_PATH}`,
    hookSecret: projectHookSecret,
    configDirectoryOf: directoryOf,
    sessionOptions: wanted.valuesFor,
    openTerminal: options.openTerminal,
    commands,
    record: (event) => {
      context.record(event);
      followProjectEvent({ ...eventParts, projectSettings }, event);
    },
    sessions: () => Object.values(options.manager.snapshot().terminals),
    isAlive,
    ...claudeCodeFilesOfProjects({ context, directoryOf }),
    brainFor: (links) => projectTerminalBrain(parts, links),
    sessionGuidance: sessionGuidanceOf(parts),
    seen: (folder, seen) => {
      if (sameFolderAsWindow(folder)) projectSettings.seen(seen);
    },
    folderShown: (folder, conversation) => {
      context.options.host().setFolderConversation?.(folder, conversation);
    },
    now: options.now,
  });
  const currentProject = () => projects.current(windowFolder());
  const projectSettings = createProjectSettings(parts, {
    currentProject,
    values: () => wanted.valuesFor(windowFolder()),
  });
  const projectOptions = (patch: ProjectOptionsBody) =>
    changeProjectOptions({ ...parts, projects, projectSettings, wanted, currentProject }, patch);
  return { projects, projectSettings, currentProject, projectOptions };
}

interface ProjectOptionsParts extends Pick<WiringParts, 'context' | 'commands'> {
  projects: ProjectConversationsService;
  projectSettings: TerminalSettings;
  wanted: ProjectWanted;
  currentProject: () => AttachedProject | null;
}

interface TypedOption {
  text: string;
  seen: TerminalSeen;
}

function typedOptionLines(patch: ProjectOptionsBody): TypedOption[] {
  return [
    ...(patch.model === undefined
      ? []
      : [{ text: `${MODEL_COMMAND} ${patch.model}`, seen: { model: patch.model } }]),
    ...(patch.effort === undefined
      ? []
      : [{ text: `${EFFORT_COMMAND} ${patch.effort}`, seen: { effort: patch.effort } }]),
  ];
}

function typeWhenIdle(
  { context, commands, projects }: ProjectOptionsParts,
  { folder, sessionId, patch }: { folder: string; sessionId: string; patch: ProjectOptionsBody },
): void {
  const attempt = () => {
    const entry = projects.current(folder);
    if (entry?.conversation.sessionId !== sessionId) return;
    const session = context.options.manager.snapshot().terminals[sessionId];
    if (entry.brain.busy() || session?.state === 'working' || session?.waiting) {
      setTimeout(attempt, RESTART_CHECK_MS).unref();
      return;
    }
    void typedOptionLines(patch).reduce<Promise<unknown>>(
      (previous, { text, seen }) =>
        previous.then(async () => {
          const typed = await commands.run({ kind: 'type_into_session', sessionId, text });
          const now = projects.current(folder);
          if (typed.outcome === 'done' && now?.conversation.sessionId === sessionId) {
            now.optionsSeen(seen);
          }
        }),
      Promise.resolve(),
    );
  };
  attempt();
}

function changeProjectOptions(
  parts: ProjectOptionsParts,
  patch: ProjectOptionsBody,
): ProjectOptionsOutcome {
  const conversation = parts.currentProject()?.conversation;
  if (conversation === undefined) return { outcome: 'none' };
  if (conversation.optionsControl === 'restart') {
    parts.wanted.choose(conversation.folder, patch);
    parts.projectSettings.settingsChanged();
    return { outcome: 'applied', control: 'restart' };
  }
  if (conversation.optionsControl === 'typed' && conversation.sessionId !== null) {
    typeWhenIdle(parts, { folder: conversation.folder, sessionId: conversation.sessionId, patch });
    return { outcome: 'applied', control: 'typed' };
  }
  return { outcome: 'read_only' };
}

function createServiceHandOver(
  { context, state, commands }: WiringParts,
  { brain, terminalBrain }: { brain: BrainAdapter; terminalBrain: TerminalBrain },
): { handOver: HandOverService; toolsSecret: string } {
  const { options, settings } = context;
  const { config } = options;
  const toolsSecret = loadOrCreateSecret(config.dataDirectory, ASSISTANT_TOOLS_SECRET_FILE);
  const handOver = createHandOver({
    home: context.home,
    dataDirectory: config.dataDirectory,
    sessionId: () => state.sessionId,
    configDirectory: context.configDirectory,
    persona: () => brain.lastPersona() ?? { name: settings().name, prompt: '' },
    toolsUrl: `http://${LOOPBACK_HOST}:${String(config.port)}${ASSISTANT_TOOLS_PATH}`,
    toolsSecret,
    hookUrl: `http://${LOOPBACK_HOST}:${String(config.port)}${TERMINAL_HOOK_PATH}`,
    rules: TERMINAL_RULES,
    sessionOptions: () => ({ model: settings().model, effort: settings().effort }),
    openTerminal: options.openTerminal,
    commands,
    release: () => {
      brain.release();
    },
    resume: () => {
      terminalBrain.closed();
      brain.resume();
    },
    record: context.record,
  });
  state.handOver = handOver;
  return { handOver, toolsSecret };
}

function controlConversation(
  { state, commands }: Pick<WiringParts, 'state' | 'commands'>,
  { handOver, serviceBrain }: { handOver: HandOverService; serviceBrain: BrainAdapter },
): void {
  state.conversation.open = () => {
    if (handOver.current() !== null) return false;
    const openWhenIdle = () => {
      if (serviceBrain.busy()) {
        setTimeout(openWhenIdle, IDLE_CHECK_MS).unref();
        return;
      }
      void handOver.open().catch(() => undefined);
    };
    setTimeout(openWhenIdle, IDLE_CHECK_MS).unref();
    return true;
  };
  state.conversation.close = async () => {
    const terminalId = handedOverTerminal(state);
    if (terminalId === null) return false;
    const result = await commands.run({
      kind: 'type_into_terminal',
      terminalId,
      text: EXIT_COMMAND,
    });
    return result.outcome === 'done';
  };
}

interface Notices {
  check: () => void;
  stateChanged: (state: AssistantState) => void;
  stop: () => void;
}

function createNotices({ options }: ServiceContext, brain: BrainAdapter): Notices {
  let noticeBook = EMPTY_NOTICE_BOOK;
  let assistantState: AssistantState = 'idle';
  let checkAgain: ReturnType<typeof setTimeout> | null = null;
  const stopCheckingAgain = () => {
    if (checkAgain !== null) clearTimeout(checkAgain);
    checkAgain = null;
  };
  const check = () => {
    const round = nextNotices(noticeBook, noticeFacts(options.manager.snapshot(), options.now()));
    stopCheckingAgain();
    if (round.checkAgainInMs !== null) {
      checkAgain = setTimeout(check, round.checkAgainInMs);
      checkAgain.unref();
    }
    if (round.notices.length === 0) {
      noticeBook = round.book;
      return;
    }
    if (!mayInterrupt(assistantState, brain.busy())) return;
    const notice = `Aviso do serviço. É novo e precisa da pessoa:\n${round.notices.map((fact) => fact.text).join('\n')}`;
    if (brain.serviceTurn(notice)) noticeBook = round.book;
  };
  return {
    check,
    stateChanged: (state) => {
      assistantState = state;
    },
    stop: stopCheckingAgain,
  };
}

interface Running {
  context: ServiceContext;
  state: ServicesState;
  brain: BrainAdapter;
  authorization: AuthorizationFlow;
  checker: PausableChecker;
  handOver: HandOverService;
  projects: ProjectConversationsService;
  followWindow: () => void;
  typingHold: TypingHold;
  notices: Notices;
  frontFace: FrontFace;
  terminalSettings: TerminalSettings;
  projectSettings: TerminalSettings;
}

const SESSIONS_CHANGED: ReadonlySet<string> = new Set([
  'terminal.session_seen',
  'terminal.session_closed',
]);

function followTerminal(running: Running, event: EventEnvelope): void {
  const { terminalSettings, projectSettings, handOver } = running;
  if (event.type === 'assistant.handed_over') terminalSettings.opened();
  if (event.type === 'workspace.settings_changed') {
    queueMicrotask(() => {
      terminalSettings.settingsChanged();
      projectSettings.settingsChanged();
    });
  }
  if (event.type === 'assistant.taken_back' && terminalSettings.reopenAfterClose()) {
    setTimeout(() => {
      void handOver.open().catch(() => undefined);
    }, 0).unref();
  }
}

function followTheMode({ context, checker }: Running): void {
  if (context.settings().autonomy === 'auto') checker.warm?.();
  else checker.rest?.();
}

interface FrontFace {
  follow: (
    event: Extract<
      EventEnvelope,
      { type: 'assistant.status_changed' | 'assistant.front_window_changed' }
    >,
  ) => AssistantState | null;
}

function createFrontFace(): FrontFace {
  const states = new Map<string, AssistantState>();
  let front: string | null = null;
  return {
    follow: (event) => {
      if (event.type === 'assistant.front_window_changed') {
        front = event.payload.folder;
        if (front === null) states.clear();
        return front === null ? null : (states.get(front) ?? null);
      }
      const { folder } = event.payload;
      const { state } = event.payload.status;
      if (folder === undefined) return front === null ? state : null;
      states.set(folder, state);
      return folder === front ? state : null;
    },
  };
}

function followEvent(running: Running, event: EventEnvelope): void {
  const { state, brain, notices } = running;
  if (
    event.type === 'assistant.status_changed' ||
    event.type === 'assistant.front_window_changed'
  ) {
    const state = running.frontFace.follow(event);
    if (state === null) return;
    running.authorization.statusChanged(state);
    notices.stateChanged(state);
    notices.check();
    return;
  }
  if (event.type === 'workspace.settings_changed') {
    queueMicrotask(() => {
      followTheMode(running);
    });
  }
  if (event.type === 'assistant.conversation_chosen') {
    if (event.payload.sessionId === state.sessionId) return;
    state.sessionId = event.payload.sessionId;
    brain.release();
    brain.resume();
    return;
  }
  running.typingHold.watch(event);
  running.handOver.watch(event);
  running.projects.watch(event);
  if (SESSIONS_CHANGED.has(event.type)) queueMicrotask(running.followWindow);
  followTerminal(running, event);
  if (!event.type.startsWith('assistant.')) queueMicrotask(notices.check);
}

function startAndStop(running: Running): Pick<AssistantBrainServices, 'start' | 'pause' | 'stop'> {
  const { context, brain, checker } = running;
  const { options } = context;
  let unsubscribe: () => void = () => undefined;
  const pause = () => {
    unsubscribe();
    unsubscribe = () => undefined;
    running.notices.stop();
    brain.release();
    checker.pause();
  };
  return {
    start: async () => {
      checker.resume();
      brain.resume();
      running.notices.check();
      unsubscribe = options.store.subscribe((event) => {
        followEvent(running, event);
      });
      running.followWindow();
      await ensureAssistantHome(context.home(), options.git ?? runGit);
    },
    pause,
    stop: () => {
      pause();
      checker.close();
    },
  };
}

interface RouteParts {
  state: ServicesState;
  gate: AssistantGate;
  authorization: AuthorizationFlow;
  handOver: HandOverService;
  projects: ProjectConversationsService;
  commands: EventCommandChannel;
  runner: ReturnType<typeof createToolRunner>;
  toolsSecret: string;
  terminalBrain: TerminalBrain;
  projectOptions: (patch: ProjectOptionsBody) => ProjectOptionsOutcome;
  sessionGuidance: SessionGuidance;
}

function routesOf(parts: RouteParts): AssistantBrainRoutes {
  const { state, gate, handOver, toolsSecret } = parts;
  return {
    gate,
    models: () =>
      (state.modelChoices ?? []).map(({ id, label, effortLevels }) => ({
        id,
        label,
        effortLevels: [...effortLevels],
      })),
    flow: parts.authorization,
    handOver,
    projects: parts.projects,
    projectOptions: parts.projectOptions,
    commands: parts.commands,
    tools: {
      run: parts.runner.fromATerminal,
      holdsSecret: holdsSecret(toolsSecret),
      availableTools: () => gate.availableTools(),
    },
    terminalHook: {
      holdsSecret: holdsSecret(toolsSecret),
      brain: parts.terminalBrain,
      active: () => handOver.current() !== null,
      ended: () => {
        handOver.takeBack('session_ended');
      },
      sessionSeen: (sessionId) => {
        state.handedOverSession = sessionId;
      },
      sessionGuidance: parts.sessionGuidance,
    },
  };
}

function initialState(context: ServiceContext): ServicesState {
  return {
    sessionId: restoreRecorded(context),
    modelChoices: null,
    userServersInUse: [],
    flow: null,
    launchSession: null,
    handOver: null,
    handedOverSession: null,
    conversation: { open: () => false, close: () => Promise.resolve(false) },
  };
}

function createToolSide(wiring: WiringParts, gate: AssistantGate) {
  const { context, state, knowledge } = wiring;
  const browserFacts = createBrowserFacts();
  const session = createSessionExtras({ context, state, knowledge, browserFacts });
  const factsOf = (call: ToolCall) => factsOfCall({ context, knowledge, browserFacts }, call);
  const executors = createExecutors(wiring);
  const runner = createToolRunner({
    gate,
    executors,
    factsOf,
    beforeGate: knowledge.delivery.beforeGate,
  });
  const toolServer = (context.options.toolServer ?? createAssistantToolServer)(
    runner.screenedByTheSession,
  );
  return { session, factsOf, runner, toolServer };
}

function launchSessions(
  { context, knowledge, commands }: WiringParts,
  authorization: AuthorizationFlow,
): SessionLauncher {
  const { manager, now } = context.options;
  return createSessionLauncher({
    projectsFolder: context.projectsFolder,
    home: context.home,
    projects: () => knowledge.cards.projects(),
    projectIdOf: knowledge.lookup.projectIdOf,
    accountFor: (projectId) =>
      accountForProject(manager.snapshot(), { projectId, now: now() })?.id ?? null,
    personSaid: () => authorization.lastHeard(),
    commands,
    git: context.options.git ?? runGit,
  });
}

function sessionGuidanceOf({ context }: Pick<WiringParts, 'context'>): SessionGuidance {
  const languageOf = (folder: string | null) =>
    conversationLanguageOf(context.options.host().voiceOfFolder?.(folder) ?? context.voiceInUse());
  return {
    atStart: (folder) =>
      voicedSessionGuidance({ name: context.settings().name, language: languageOf(folder) }),
    languageOf,
    languageChanged: (language) => voiceLanguageChange({ name: context.settings().name, language }),
  };
}

function createBrains(wiring: WiringParts, gate: AssistantGate) {
  const tools = createToolSide(wiring, gate);
  const serviceBrain = createServiceBrain({ ...wiring, ...tools, gate });
  const { terminalBrain, terminalSettings } = createTerminalSide(wiring, gate);
  const { projects, projectSettings, currentProject, projectOptions } = createProjectSide(wiring);
  const followWindow = () => {
    projects.follow(windowFolderOf(wiring.context));
  };
  const inTerminal = () => handedOverTerminal(wiring.state) !== null;
  const brain = createSyncedBrain({
    service: serviceBrain,
    terminal: terminalBrain,
    inTerminal,
    project: () => currentProject()?.brain ?? null,
    projects,
    language: wiring.context.answerLanguage,
  });
  const brainFor = createFaceBrains({
    root: rootConversation({ serviceBrain, terminalBrain, inTerminal }),
    projectOf: (folder) => projects.current(folder)?.brain ?? null,
    projects,
    language: wiring.context.answerLanguage,
  });
  return {
    ...tools,
    serviceBrain,
    terminalBrain,
    sessionGuidance: sessionGuidanceOf(wiring),
    terminalSettings,
    projects,
    projectSettings,
    projectOptions,
    followWindow,
    brain,
    brainFor,
  };
}

function rootConversation({
  serviceBrain,
  terminalBrain,
  inTerminal,
}: {
  serviceBrain: BrainAdapter;
  terminalBrain: TerminalBrain;
  inTerminal: () => boolean;
}): Brain {
  return {
    listen: (listener) => {
      const leaveService = serviceBrain.listen(listener);
      const leaveTerminal = terminalBrain.listen(listener);
      return () => {
        leaveService();
        leaveTerminal();
      };
    },
    send: (turn) => {
      if (inTerminal()) terminalBrain.send(typedWithImagePaths(turn));
      else serviceBrain.send(turn);
    },
    interrupt: (turnId) => {
      terminalBrain.interrupt(turnId);
      serviceBrain.interrupt(turnId);
    },
    canPlace: () => inTerminal() && terminalBrain.canPlace(),
    place: (draft) =>
      inTerminal() ? terminalBrain.place(draftWithImagePaths(draft)) : Promise.resolve('failed'),
  };
}

function createFlow(
  { context, state }: WiringParts,
  { gate, brain }: { gate: AssistantGate; brain: BrainAdapter },
): AuthorizationFlow {
  const authorization = createAuthorizationFlow({
    gate,
    now: context.options.now,
    newId: context.options.newId,
    serviceTurn: (notice) => {
      brain.serviceTurn(notice);
    },
  });
  state.flow = authorization;
  return authorization;
}

function createWiring(
  context: ServiceContext,
  state: ServicesState,
): { wiring: WiringParts; typingHold: TypingHold } {
  const { options } = context;
  const answerChannel = createEventCommandChannel({
    record: context.record,
    newId: options.newId,
    now: options.now,
  });
  const typingHold = createTypingHold({
    channel: answerChannel,
    sessions: () => options.manager.snapshot().terminals,
    turnEndedInTranscript: (session) =>
      transcriptShowsTurnEnded(transcriptPathOf(session, options.config.claudeConfigDirectory)),
  });
  return {
    wiring: {
      context,
      state,
      knowledge: createKnowledge(context),
      commands: typingHold.commands,
      answerChannel,
    },
    typingHold,
  };
}

export function createAssistantBrainServices(
  options: AssistantBrainServicesOptions,
): AssistantBrainServices {
  const context = createServiceContext(options);
  const state = initialState(context);
  const { gate, checker } = createGate(context);
  const { wiring, typingHold } = createWiring(context, state);
  const { commands } = wiring;
  const brains = createBrains(wiring, gate);
  const { brain, projects } = brains;
  const authorization = createFlow(wiring, { gate, brain });
  state.launchSession = launchSessions(wiring, authorization);
  const { handOver, toolsSecret } = createServiceHandOver(wiring, brains);
  controlConversation(wiring, { handOver, serviceBrain: brains.serviceBrain });
  const running: Running = {
    ...brains,
    context,
    state,
    authorization,
    checker,
    handOver,
    typingHold,
    notices: createNotices(context, brain),
    frontFace: createFrontFace(),
  };
  return {
    brain,
    brainFor: brains.brainFor,
    flow: authorization,
    gate,
    handOver,
    projects,
    commands,
    mask: context.mask,
    warm: (shape) => {
      if (context.settings().autonomy === 'auto') checker.warm?.();
      return brain.warm(shape);
    },
    routes: routesOf({ ...brains, state, gate, authorization, handOver, commands, toolsSecret }),
    ...startAndStop(running),
  };
}
