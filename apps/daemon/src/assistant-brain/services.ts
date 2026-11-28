import {
  allowedConnectors,
  type AssistantMcpServer,
  createAssistantBrain,
  createAssistantToolServer,
  createModelJudge,
  createModelRelayCheck,
  listAccountMcpServers,
  type RunAssistantTool,
  type SituationInput,
} from '@crowd-control/assistant-brain';
import {
  type AssistantGate,
  createAssistantGate,
  type Judge,
  type RelayCheck,
} from '@crowd-control/assistant-gate';
import { accountInUse } from '@crowd-control/core';
import {
  ASSISTANT_STREAM,
  ASSISTANT_TOOLS_PATH,
  ASSISTANT_TOOLS_SECRET_FILE,
  type AssistantSettingKey,
  assistantSettingsOf,
  type EventEnvelope,
  LOOPBACK_HOST,
  type LoopSummary,
  type OpenedTerminal,
  type TerminalPurpose,
} from '@crowd-control/protocol';
import type { AssistantHost } from '../assistant/assistant-host.ts';
import { assistantHomeOf, ensureAssistantHome, type RunGit, runGit } from '../assistant-home.ts';
import type { DaemonConfig } from '../config.ts';
import type { EventStore } from '../event-store.ts';
import type { LoopReader } from '../loops.ts';
import { holdsSecret, loadOrCreateSecret } from '../security.ts';
import type { WorkspaceManager } from '../workspace-manager.ts';
import { type AuthorizationFlow, createAuthorizationFlow } from './authorization.ts';
import { type BrainAdapter, createBrainAdapter, type CreateBrain } from './brain-adapter.ts';
import { createEventCommandChannel, type EventCommandChannel } from './command-channel.ts';
import { createHandOver, type HandOverService } from './hand-over.ts';
import type { AssistantBrainRoutes } from './routes.ts';
import { createToolRunner } from './tool-runner.ts';
import { createToolExecutors } from './tools.ts';

const CLAUDE_AI_SCOPE = 'claudeai';

type McpServerStatus = Awaited<ReturnType<typeof listAccountMcpServers>>[number];

export interface AssistantBrainServicesOptions {
  config: Pick<DaemonConfig, 'dataDirectory' | 'port' | 'browseRoot'>;
  manager: WorkspaceManager;
  store: Pick<EventStore, 'append' | 'subscribe' | 'readStream'>;
  loops: Pick<LoopReader, 'list' | 'read' | 'pause' | 'resume' | 'setMode'>;
  openTerminal: (purpose: TerminalPurpose) => Promise<OpenedTerminal>;
  host: () => Pick<AssistantHost, 'setMuted' | 'stopSpeaking'>;
  now: () => Date;
  newId: () => string;
  createBrain?: CreateBrain;
  judge?: Judge;
  relay?: RelayCheck;
  listMcpServers?: (configDirectory: string | null, home: string) => Promise<McpServerStatus[]>;
  toolServer?: (run: RunAssistantTool) => AssistantMcpServer;
  git?: RunGit;
}

export interface AssistantBrainServices {
  brain: BrainAdapter;
  flow: AuthorizationFlow;
  gate: AssistantGate;
  handOver: HandOverService;
  commands: EventCommandChannel;
  routes: AssistantBrainRoutes;
  start: () => Promise<void>;
  stop: () => void;
}

function lastSessionIn(events: readonly EventEnvelope[]): string | null {
  const started = events.findLast((event) => event.type === 'assistant.conversation_started');
  return started?.type === 'assistant.conversation_started' ? started.payload.sessionId : null;
}

export function createAssistantBrainServices(
  options: AssistantBrainServicesOptions,
): AssistantBrainServices {
  const { manager, store, loops, now, newId, config } = options;
  const settings = () => assistantSettingsOf(manager.snapshot().settings);
  const home = () =>
    assistantHomeOf({
      chosenHome: null,
      projectsFolder: manager.snapshot().settings.projectsFolder ?? config.browseRoot,
    });
  const configDirectory = () => accountInUse(manager.snapshot(), now())?.configDirectory ?? null;
  const record = (event: Parameters<EventStore['append']>[0]) => {
    store.append(event);
  };
  let sessionId = lastSessionIn(store.readStream(ASSISTANT_STREAM, 0));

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

  const gateSettings: Partial<Record<AssistantSettingKey, () => unknown>> = {
    name: () => settings().name,
    wakeByVoice: () => settings().wakeByVoice,
    wakePhrases: () => settings().wakePhrases,
    model: () => settings().model,
    voice: () => settings().voice,
    persona: () => settings().personaPath,
    teamsSending: () => false,
  };
  const gate = createAssistantGate({
    judge,
    relay,
    settings: { read: (key) => gateSettings[key]?.() },
    record,
    now,
    newId,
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

  const executors = createToolExecutors({
    workspace: () => manager.snapshot(),
    situation,
    projectPath: (projectId) => manager.projectPath(projectId),
    loops,
    commands,
    updateAssistantSettings: (patch) => {
      manager.updateSettings({ assistant: { ...settings(), ...patch } });
    },
    mute: () => {
      options.host().setMuted(true);
    },
    stopSpeaking: () => {
      options.host().stopSpeaking();
    },
    askYou: (what) => {
      record({ type: 'assistant.asked_you', payload: { what } });
    },
  });
  const runner = createToolRunner({ gate, executors });
  const toolServer = (options.toolServer ?? createAssistantToolServer)(runner.screenedByTheSession);

  const listMcpServers =
    options.listMcpServers ??
    ((directory: string | null, folder: string) =>
      listAccountMcpServers({ configDirectory: directory, dataDirectory: folder }));
  const connectorsFor = async (directory: string | null) => {
    const servers = await listMcpServers(directory, home()).catch(() => []);
    const connected = servers
      .filter((server) => server.scope === CLAUDE_AI_SCOPE)
      .map((server) => server.name);
    return allowedConnectors(servers, new Set(connected));
  };

  let flow: AuthorizationFlow | null = null;
  const brain = createBrainAdapter({
    createBrain: options.createBrain ?? createAssistantBrain,
    home,
    gate,
    toolServer,
    configDirectory,
    connectorsFor,
    situation,
    storedSession: () => sessionId,
    sessionStarted: (id) => {
      sessionId = id;
      record({ type: 'assistant.conversation_started', payload: { sessionId: id } });
    },
    utteranceFor: (text) => flow?.utteranceFor(text) ?? null,
    noticeFor: (utterance) => flow?.noticeFor(utterance) ?? Promise.resolve(null),
    waitsForYou: () => flow?.waitsForYou() ?? false,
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

  const toolsSecret = loadOrCreateSecret(config.dataDirectory, ASSISTANT_TOOLS_SECRET_FILE);
  const handOver = createHandOver({
    home,
    dataDirectory: config.dataDirectory,
    sessionId: () => sessionId,
    configDirectory,
    persona: () => brain.lastPersona() ?? { name: settings().name, prompt: '' },
    toolsUrl: `http://${LOOPBACK_HOST}:${String(config.port)}${ASSISTANT_TOOLS_PATH}`,
    toolsSecret,
    openTerminal: options.openTerminal,
    release: () => {
      brain.release();
    },
    resume: () => {
      brain.resume();
    },
    record,
  });

  let unsubscribe: () => void = () => undefined;

  return {
    brain,
    flow: authorization,
    gate,
    handOver,
    commands,
    routes: {
      gate,
      flow: authorization,
      handOver,
      commands,
      tools: {
        run: runner.fromATerminal,
        holdsSecret: holdsSecret(toolsSecret),
        availableTools: () => gate.availableTools(),
      },
    },
    start: async () => {
      unsubscribe = store.subscribe((event) => {
        if (event.type === 'assistant.status_changed') {
          authorization.statusChanged(event.payload.status.state);
          return;
        }
        handOver.watch(event);
      });
      await ensureAssistantHome(home(), options.git ?? runGit);
    },
    stop: () => {
      unsubscribe();
      brain.release();
    },
  };
}
