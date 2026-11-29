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
  createModelChecker,
  createModelJudge,
  createModelRelayCheck,
  listAccountMcpServers,
  type ModelChoice,
  readUserServerDefinitions,
  type RewriteInput,
  type UserServerDefinitions,
  type RunAssistantTool,
  type SituationInput,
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
} from '@crowd-control/protocol';
import type { PersonaChange } from '../assistant/persona-file.ts';
import type { AssistantHost } from '../assistant/assistant-host.ts';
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
import { createTerminalBrain, terminalTarget } from './terminal-brain.ts';
import { TERMINAL_RULES } from './terminal-prompts.ts';
import { isAlive } from '../observation/machine.ts';
import { TERMINAL_HOOK_PATH } from './terminal-hook.ts';
import {
  createTerminalSettings,
  RESTART_CHECK_MS,
  type SessionValues,
} from './terminal-settings.ts';
import type { ProjectOptionsOutcome } from './routes.ts';
import { createEventCommandChannel, type EventCommandChannel } from './command-channel.ts';
import { createHandOver, type HandOverService } from './hand-over.ts';
import {
  createProjectConversations,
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
import { createToolExecutors } from './tools.ts';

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
    setProjectConversation?: (conversation: ProjectConversation | null) => void;
    voiceRefusal?: (voiceId: string) => string | null;
    voice?: () => string;
    persona?: () => PersonaView;
    personaText?: () => string;
    changePersona?: (change: PersonaChange) => unknown;
    voices?: () => readonly AssistantVoice[] | null;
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
  desktop?: () => AssistantDesktop | null;
}

export interface AssistantBrainServices {
  brain: BrainAdapter;
  flow: AuthorizationFlow;
  gate: AssistantGate;
  handOver: HandOverService;
  projects: ProjectConversationsService;
  commands: EventCommandChannel;
  routes: AssistantBrainRoutes;
  mask: SecretMask;
  warm: (shape: Parameters<BrainAdapter['warm']>[0]) => Promise<void>;
  start: () => Promise<void>;
  stop: () => void;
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

export function createAssistantBrainServices(
  options: AssistantBrainServicesOptions,
): AssistantBrainServices {
  const { manager, store, loops, now, newId, config } = options;
  const settings = () => assistantSettingsOf(manager.snapshot().settings);
  const home = () =>
    assistantHomeOf({
      chosenHome: config.assistantHome ?? settings().home,
      projectsFolder: projectsFolder(),
    });
  const configDirectory = () => accountInUse(manager.snapshot(), now())?.configDirectory ?? null;
  const mask = createSecretMask();
  const record = (event: Parameters<EventStore['append']>[0]) => {
    store.append(mask.maskDeep(event));
  };
  const recorded = store.readStream(ASSISTANT_STREAM, 0);
  let sessionId = lastSessionIn(recorded);
  const secretFilesRecorded = lastSecretFilesIn(recorded);
  if (
    Object.keys(settings().secretFiles).length === 0 &&
    Object.keys(secretFilesRecorded).length > 0
  ) {
    manager.updateSettings({ assistant: { secretFiles: secretFilesRecorded } });
  }
  const projectsFolder = () => manager.snapshot().settings.projectsFolder ?? config.browseRoot;

  const modelCheck = () => ({
    configDirectory: configDirectory(),
    model: settings().model,
    dataDirectory: home(),
  });
  const judge: Judge = options.judge ?? {
    decide: (items, utterance) => createModelJudge(modelCheck()).decide(items, utterance),
  };
  const relay: RelayCheck = options.relay ?? {
    isFaithfulRelay: (utterance, requestText) =>
      createModelRelayCheck(modelCheck()).isFaithfulRelay(utterance, requestText),
  };

  const voiceInUse = () => options.host().voice?.() ?? settings().voice;
  const answerLanguage = () => answerLanguageOf(settings().answerLanguage, voiceInUse());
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
  const checker: WarmChecker = options.checker ?? createModelChecker(modelCheck);
  const gate = createAssistantGate({
    judge,
    relay,
    checker,
    settings: { read: settingValue },
    record,
    now,
    newId,
    protect: (values) => {
      mask.protect(values);
    },
  });

  const commands = createEventCommandChannel({ record, newId, now });

  async function loopsByProject(): Promise<Record<string, LoopSummary[]>> {
    const projects = Object.values(manager.snapshot().projects);
    const listed = await Promise.all(
      projects.map(async (project) => {
        const found = await loops.list(project.path).catch(() => ({ loops: [] }));
        return [project.id, found.loops] as const;
      }),
    );
    return Object.fromEntries(listed);
  }

  const situation = async (): Promise<SituationInput> => ({
    state: manager.snapshot(),
    now: now(),
    loops: await loopsByProject(),
  });

  const files = createProjectFiles({
    projectsFolder,
    dataDirectory: config.dataDirectory,
    secretMode: (project) => settings().secretFiles[project] ?? 'names',
    mask,
  });
  const memory = createMemory({
    home,
    mask: mask.mask,
    ...(options.git ? { git: options.git } : {}),
  });
  const writeCard: CardWriter =
    options.writeCard ?? ((sources) => createModelCardWriter(modelCheck())(sources));
  const claudeConfig = () => configDirectory() ?? config.claudeConfigDirectory;
  const writeOwnerCard: OwnerCardWriter =
    options.writeOwnerCard ?? ((sources) => createModelOwnerCardWriter(modelCheck())(sources));
  const cards = createProjectCards({
    projectsFolder,
    home,
    writeCard,
    writeOwnerCard,
    claudeConfigDirectory: claudeConfig,
    ...(options.git ? { git: options.git } : {}),
  });
  const folderOfProjectId = (projectId: string | null): ProjectFolder | null => {
    const registered = projectId === null ? undefined : manager.snapshot().projects[projectId];
    if (!registered) return null;
    const path = realPath(registered.path);
    return cards.projects().find((project) => realPath(project.path) === path) ?? null;
  };
  const projectIdOf = (path: string): string | null =>
    Object.values(manager.snapshot().projects).find(
      (project) => realPath(project.path) === realPath(path),
    )?.id ?? null;
  const projectOfCall = (call: ToolCall): string | null => {
    const input = (call.input ?? {}) as Record<string, unknown>;
    if (SESSION_TOOLS.has(call.toolName) && typeof input.sessionId === 'string') {
      const session = manager.snapshot().terminals[input.sessionId];
      return folderOfProjectId(session?.projectId ?? null)?.name ?? null;
    }
    if (PROJECT_TOOLS.has(call.toolName) && typeof input.projectId === 'string') {
      return folderOfProjectId(input.projectId)?.name ?? null;
    }
    if (call.toolName === OPEN_SESSION_TOOL && typeof input.project === 'string') {
      const name = input.project;
      return cards.projects().some((project) => project.name === name) ? name : null;
    }
    return null;
  };
  const vocabulary = () =>
    cards.projects().map((project) => {
      const projectId = projectIdOf(project.path);
      const titles = Object.values(manager.snapshot().terminals)
        .filter((session) => projectId !== null && session.projectId === projectId)
        .flatMap((session) => session.title ?? []);
      const registered =
        projectId === null ? [] : [manager.snapshot().projects[projectId]?.name ?? ''];
      return {
        name: project.name,
        terms: [...registered, ...titles, ...projectSources(project, claudeConfig()).skills],
      };
    });
  const writingRules = (projects: readonly string[]) => {
    const owner = ownerRules(claudeConfig());
    const ownerWriting = owner === null ? null : writingRulesIn(owner, 'CLAUDE.md da pessoa');
    const projectWriting = projects.flatMap((name) => {
      const folder = cards.projects().find((project) => project.name === name);
      return folder ? projectWritingRules(folder.path) : [];
    });
    return [...(ownerWriting === null ? [] : [ownerWriting]), ...projectWriting].join('\n\n');
  };
  const delivery = createRulesDelivery({
    vocabulary,
    card: (project) => cards.read(project),
    writingRules,
    projectOfCall,
  });
  const readRuleSource = (input: {
    source: 'owner_rules' | 'project_memory';
    project?: string;
    file?: string;
  }) => {
    if (input.source === 'owner_rules')
      return ownerRules(claudeConfig()) ?? 'Não há regras gerais.';
    const folder = cards.projects().find((project) => project.name === input.project);
    if (!folder) throw new Refused(`Não há projeto ${input.project ?? ''} na pasta dos projetos.`);
    return input.file === undefined
      ? (claudeMemoryIndex(claudeConfig(), folder.path) ?? 'O projeto não tem memória do Claude.')
      : claudeMemoryNote(claudeConfig(), folder.path, input.file);
  };
  const carriesSecretValue = (input: unknown): boolean =>
    stringsIn(input).some((text) => mask.mask(text) !== text);
  const browserFacts = createBrowserFacts();
  const injectedSecrets = createSecretMask();
  let modelChoices: readonly ModelChoice[] | null = null;
  const rewriteInput: RewriteInput = (call) => {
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
  };
  const session: SessionExtras = {
    effort: () => settings().effort,
    knownModels: () => modelChoices,
    modelsListed: (models) => {
      modelChoices = models;
    },
    warn: (text) => {
      process.stderr.write(`${ASSISTANT_WARNING_PREFIX}${text}\n`);
    },
    rewriteInput,
    answerLanguage,
    afterTool: (call, response) => {
      browserFacts.observe(call, response);
      if (injectedSecrets.size() === 0) return undefined;
      const covered = injectedSecrets.maskDeep(response);
      return JSON.stringify(covered) === JSON.stringify(response) ? undefined : covered;
    },
  };
  const factsOf = (call: ToolCall): Promise<CallFacts> => {
    const input = call.input as { path?: unknown } | null;
    const known = {
      ...NO_FACTS,
      carriesSecretValue: carriesSecretValue(call.input),
      ...browserFacts.factsFor(call),
    };
    if (!FILE_TOOLS.has(call.toolName) || typeof input?.path !== 'string') {
      return Promise.resolve(known);
    }
    const { insideProjects, secret, secretReadable } = files.resolve(input.path);
    return Promise.resolve({ ...known, path: { insideProjects, secret, secretReadable } });
  };
  let flowForTools: AuthorizationFlow | null = null;
  let launchSession: ReturnType<typeof createSessionLauncher> = () =>
    Promise.resolve({ text: 'O serviço ainda está subindo.', isError: true });

  const executors = createToolExecutors({
    workspace: () => manager.snapshot(),
    situation,
    projectPath: (projectId) => manager.projectPath(projectId),
    loops,
    commands,
    updateAssistantSettings: (patch) => {
      manager.updateSettings({ assistant: { ...settings(), ...patch } });
    },
    changeIdentity: (patch) => {
      options.host().changeIdentity(patch);
    },
    voiceRefusal: (voiceId) => options.host().voiceRefusal?.(voiceId) ?? null,
    settingValue,
    identityDeclares,
    changePersona: (change) => {
      const host = options.host();
      if (host.changePersona === undefined) throw new Error('the persona file cannot change here');
      host.changePersona(change);
    },
    voices: () => options.host().voices?.() ?? null,
    models: () => modelChoices,
    mute: () => {
      options.host().setMuted(true);
    },
    stopSpeaking: () => {
      options.host().stopSpeaking();
    },
    askYou: (what) => {
      record({ type: 'assistant.asked_you', payload: { what } });
    },
    memory,
    cards,
    files,
    saidAt: (utteranceId) =>
      flowForTools?.utteranceById(utteranceId)?.capturedAt ?? now().toISOString(),
    openSession: (input) => launchSession(input),
    desktop: options.desktop ?? (() => null),
    conversation: {
      open: () => conversation.open(),
      close: () => conversation.close(),
    },
    realBrowser: () => {
      if (settings().claudeInChrome) return CHROME_NAVIGATE;
      return userServersInUse.includes(PLAYWRIGHT) ? PLAYWRIGHT_NAVIGATE : null;
    },
    readRuleSource,
  });
  const runner = createToolRunner({ gate, executors, factsOf, beforeGate: delivery.beforeGate });
  const toolServer = (options.toolServer ?? createAssistantToolServer)(runner.screenedByTheSession);

  const listMcpServers =
    options.listMcpServers ??
    ((directory: string | null, folder: string) =>
      listAccountMcpServers({ configDirectory: directory, dataDirectory: folder }));
  let userServersInUse: string[] = [];
  const connectorsFor = async (directory: string | null) => {
    const servers = await listMcpServers(directory, home()).catch(() => []);
    const connected = servers
      .filter((server) => server.scope === CLAUDE_AI_SCOPE)
      .map((server) => server.name);
    const definitions = (
      options.userServerDefinitions ??
      ((folder: string | null) => readUserServerDefinitions(accountConfigFile(folder)))
    )(directory);
    const userServers = allowedUserServers(servers, {
      allowed: new Set(settings().allowedMcpServers ?? connectedUserServers(servers)),
      definitions,
    });
    mask.remember(Object.values(userServers).flatMap(secretValuesOfServer));
    userServersInUse = Object.keys(userServers);
    return {
      ...allowedConnectors(servers, new Set(settings().allowedConnectors ?? connected)),
      ...userServers,
    };
  };

  const conversation = {
    open: (): boolean => false,
    close: (): Promise<boolean> => Promise.resolve(false),
  };
  let flow: AuthorizationFlow | null = null;
  const serviceContext = async () => {
    const owner = await cards.ownerCard().catch(() => null);
    return [
      ...(owner === null ? [] : [`Regras gerais da pessoa (valem sempre):\n${owner}`]),
      `Memória (o que a pessoa pediu para lembrar):\n${memory.index()}`,
      `Cartões dos projetos:\n${cards.index()}`,
    ].join('\n\n');
  };
  const serviceBrain = createBrainAdapter({
    createBrain: options.createBrain ?? createAssistantBrain,
    home,
    gate,
    toolServer,
    configDirectory,
    chrome: () => settings().claudeInChrome,
    allowedServers: () =>
      JSON.stringify([settings().allowedConnectors, settings().allowedMcpServers]),
    connectorsFor,
    storedSession: () => sessionId,
    sessionStarted: (id) => {
      sessionId = id;
      record({ type: 'assistant.conversation_started', payload: { sessionId: id } });
    },
    utteranceFor: (text) => flow?.utteranceFor(text) ?? null,
    noticeFor: (utterance) => flow?.noticeFor(utterance) ?? Promise.resolve(null),
    waitsForYou: () => flow?.waitsForYou() ?? false,
    factsOf,
    beforeGate: delivery.beforeGate,
    session,
    attach: (words) => delivery.cardsFor(words),
    compacted: () => {
      delivery.forget();
    },
    context: serviceContext,
    mask: mask.mask,
    turnEnded: (result) => {
      process.stderr.write(`${ASSISTANT_TURN_REPORT_PREFIX}${JSON.stringify(result)}\n`);
    },
  });
  let handedOverTerminal: () => string | null = () => null;
  const terminalBrain = createTerminalBrain({
    target: () => terminalTarget(handedOverTerminal()),
    language: answerLanguage,
    commands,
    gate,
    utteranceFor: (text) => flow?.utteranceFor(text) ?? null,
    noticeFor: (utterance) => flow?.noticeFor(utterance) ?? Promise.resolve(null),
    context: serviceContext,
    attach: (words) => delivery.cardsFor(words),
    waitsForYou: () => flow?.waitsForYou() ?? false,
    mask: mask.mask,
    seen: (seen) => {
      terminalSettings.seen(seen);
    },
  });
  const terminalSettings = createTerminalSettings({
    settings: () => ({ model: settings().model, effort: settings().effort }),
    write: (patch) => {
      manager.updateSettings({ assistant: patch });
    },
    recordMode: (permissionMode) => {
      record({ type: 'assistant.terminal_seen', payload: { permissionMode } });
    },
    inTerminal: () => handedOverTerminal() !== null,
    idle: () => !terminalBrain.busy(),
    restart: () => {
      void conversation.close();
    },
  });
  const projectWanted = new Map<string, SessionValues>();
  const projectSessionValues = (folder: string): SessionValues => {
    const chosen = [...projectWanted].find(([key]) => sameFolder(key, folder))?.[1];
    return chosen ?? { model: settings().model, effort: settings().effort };
  };
  const configDirectoryOf = (folder: string) => {
    const projectId = projectIdOf(folder);
    return (
      (projectId === null
        ? null
        : accountForProject(manager.snapshot(), { projectId, now: now() })?.configDirectory) ??
      configDirectory()
    );
  };
  const projectHookSecret = loadOrCreateSecret(config.dataDirectory, ASSISTANT_TOOLS_SECRET_FILE);
  const lastProjectSession = new Map<string, string>();
  const projects = createProjectConversations({
    dataDirectory: config.dataDirectory,
    hookUrl: `http://${LOOPBACK_HOST}:${String(config.port)}${PROJECT_CONVERSATION_HOOK_PATH}`,
    hookSecret: projectHookSecret,
    configDirectoryOf,
    sessionOptions: projectSessionValues,
    openTerminal: options.openTerminal,
    commands,
    record: (event) => {
      record(event);
      if (event.type === 'assistant.project_conversation_attached') {
        if (event.payload.sessionId !== null) {
          lastProjectSession.set(event.payload.folder, event.payload.sessionId);
        }
        if (sameFolderAsWindow(event.payload.folder)) {
          projectSettings.opened();
          options.host().setProjectConversation?.(event.payload);
        }
      }
      if (event.type === 'assistant.project_conversation_detached') {
        if (sameFolderAsWindow(event.payload.folder)) {
          options.host().setProjectConversation?.(null);
        }
        if (event.payload.reason === 'terminal_closed' && projectSettings.reopenAfterClose()) {
          const sessionToResume = lastProjectSession.get(event.payload.folder) ?? null;
          setTimeout(() => {
            void projects.attach(event.payload.folder, sessionToResume).catch(() => undefined);
          }, 0).unref();
        }
      }
    },
    sessions: () => Object.values(manager.snapshot().terminals),
    isAlive,
    history: (folder) =>
      projectHistory(
        configDirectoryOf(folder) ?? config.claudeConfigDirectory,
        folder,
        SESSIONS_LISTED,
      ),
    brainFor: ({ target, seen }) =>
      createTerminalBrain({
        target,
        commands,
        gate: { startTurn: () => undefined, items: () => [] },
        utteranceFor: () => null,
        noticeFor: () => Promise.resolve(null),
        waitsForYou: () => false,
        mask: mask.mask,
        seen,
        language: answerLanguage,
        speech: 'final_answer',
      }),
    seen: (folder, seen) => {
      if (sameFolderAsWindow(folder)) projectSettings.seen(seen);
    },
  });
  const windowFolder = () =>
    options.host().windowFolder?.() ?? options.host().conversations?.().folder ?? home();
  const sameFolderAsWindow = (folder: string) => sameFolder(folder, windowFolder());
  const currentProject = () => projects.current(windowFolder());
  const projectSettings = createTerminalSettings({
    settings: () => projectSessionValues(windowFolder()),
    recordMode: (permissionMode) => {
      record({ type: 'assistant.terminal_seen', payload: { permissionMode } });
    },
    inTerminal: () => currentProject()?.conversation.origin === 'opened',
    idle: () => !(currentProject()?.brain.busy() ?? false),
    restart: () => {
      const terminalId = currentProject()?.conversation.terminalId ?? null;
      if (terminalId === null) return;
      void commands.run({ kind: 'type_into_terminal', terminalId, text: EXIT_COMMAND });
    },
  });
  const typeWhenIdle = (folder: string, sessionId: string, patch: ProjectOptionsBody) => {
    const attempt = () => {
      const entry = projects.current(folder);
      if (entry?.conversation.sessionId !== sessionId) return;
      const session = manager.snapshot().terminals[sessionId];
      if (entry.brain.busy() || session?.state === 'working' || session?.waiting) {
        setTimeout(attempt, RESTART_CHECK_MS).unref();
        return;
      }
      const lines = [
        ...(patch.model === undefined ? [] : [`${MODEL_COMMAND} ${patch.model}`]),
        ...(patch.effort === undefined ? [] : [`${EFFORT_COMMAND} ${patch.effort}`]),
      ];
      void lines.reduce<Promise<unknown>>(
        (previous, text) =>
          previous.then(() => commands.run({ kind: 'type_into_session', sessionId, text })),
        Promise.resolve(),
      );
    };
    attempt();
  };

  const changeProjectOptions = (patch: ProjectOptionsBody): ProjectOptionsOutcome => {
    const conversation = currentProject()?.conversation;
    if (conversation === undefined) return { outcome: 'none' };
    if (conversation.optionsControl === 'restart') {
      projectWanted.set(conversation.folder, {
        ...projectSessionValues(conversation.folder),
        ...patch,
      });
      projectSettings.settingsChanged();
      return { outcome: 'applied', control: 'restart' };
    }
    if (conversation.optionsControl === 'typed' && conversation.sessionId !== null) {
      typeWhenIdle(conversation.folder, conversation.sessionId, patch);
      return { outcome: 'applied', control: 'typed' };
    }
    return { outcome: 'read_only' };
  };

  const brain = createSyncedBrain({
    service: serviceBrain,
    terminal: terminalBrain,
    inTerminal: () => handedOverTerminal() !== null,
    project: () => currentProject()?.brain ?? null,
    projects,
  });
  const authorization = createAuthorizationFlow({
    gate,
    now,
    newId,
    serviceTurn: (notice) => {
      brain.serviceTurn(notice);
    },
  });
  flow = authorization;
  flowForTools = authorization;
  launchSession = createSessionLauncher({
    projectsFolder,
    home,
    projects: () => cards.projects(),
    projectIdOf,
    accountFor: (projectId) =>
      accountForProject(manager.snapshot(), { projectId, now: now() })?.id ?? null,
    personSaid: () => authorization.lastHeard(),
    commands,
    git: options.git ?? runGit,
  });

  const toolsSecret = loadOrCreateSecret(config.dataDirectory, ASSISTANT_TOOLS_SECRET_FILE);
  const handOver = createHandOver({
    home,
    dataDirectory: config.dataDirectory,
    sessionId: () => sessionId,
    configDirectory,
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
    record,
  });
  handedOverTerminal = () => handOver.current()?.terminalId ?? null;
  conversation.open = () => {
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
  conversation.close = async () => {
    const terminalId = handedOverTerminal();
    if (terminalId === null) return false;
    const result = await commands.run({
      kind: 'type_into_terminal',
      terminalId,
      text: EXIT_COMMAND,
    });
    return result.outcome === 'done';
  };

  const followTerminal = (event: EventEnvelope) => {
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
  };

  let unsubscribe: () => void = () => undefined;
  let noticeBook = EMPTY_NOTICE_BOOK;
  let waitingNotices: string[] = [];
  let assistantState: AssistantState = 'idle';

  const followTheMode = () => {
    if (settings().autonomy === 'auto') checker.warm?.();
    else checker.rest?.();
  };

  const flushNotices = () => {
    if (waitingNotices.length === 0 || !mayInterrupt(assistantState, brain.busy())) return;
    const notice = `Aviso do serviço. É novo e precisa da pessoa:\n${waitingNotices.join('\n')}`;
    if (brain.serviceTurn(notice)) waitingNotices = [];
  };
  const collectNotices = () => {
    const next = nextNotices(noticeBook, noticeFacts(manager.snapshot(), now()));
    noticeBook = next.book;
    waitingNotices.push(...next.notices.map((fact) => fact.text));
    flushNotices();
  };

  return {
    brain,
    flow: authorization,
    gate,
    handOver,
    projects,
    commands,
    mask,
    warm: (shape) => {
      if (settings().autonomy === 'auto') checker.warm?.();
      return brain.warm(shape);
    },
    routes: {
      gate,
      models: () =>
        (modelChoices ?? []).map(({ id, label, effortLevels }) => ({
          id,
          label,
          effortLevels: [...effortLevels],
        })),
      flow: authorization,
      handOver,
      projects,
      projectOptions: changeProjectOptions,
      commands,
      tools: {
        run: runner.fromATerminal,
        holdsSecret: holdsSecret(toolsSecret),
        availableTools: () => gate.availableTools(),
      },
      terminalHook: {
        holdsSecret: holdsSecret(toolsSecret),
        brain: terminalBrain,
        active: () => handOver.current() !== null,
        ended: () => {
          handOver.takeBack('session_ended');
        },
      },
    },
    start: async () => {
      collectNotices();
      unsubscribe = store.subscribe((event) => {
        if (event.type === 'assistant.status_changed') {
          authorization.statusChanged(event.payload.status.state);
          assistantState = event.payload.status.state;
          flushNotices();
          return;
        }
        if (event.type === 'workspace.settings_changed') {
          queueMicrotask(followTheMode);
        }
        if (event.type === 'assistant.conversation_chosen') {
          if (event.payload.sessionId === sessionId) return;
          sessionId = event.payload.sessionId;
          brain.release();
          brain.resume();
          return;
        }
        handOver.watch(event);
        projects.watch(event);
        followTerminal(event);
        if (!event.type.startsWith('assistant.')) queueMicrotask(collectNotices);
      });
      await ensureAssistantHome(home(), options.git ?? runGit);
    },
    stop: () => {
      unsubscribe();
      brain.release();
      checker.close?.();
    },
  };
}
