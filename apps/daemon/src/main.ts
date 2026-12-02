import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ASSISTANT_WIDGET_PATH } from '@crowd-control/protocol';
import type { AccountProbe } from '@crowd-control/account-probe';
import Database from 'better-sqlite3';
import { createAccountFolders } from './account-folders.ts';
import { createAssistantHost, realClock } from './assistant/assistant-host.ts';
import { createWindowMemory } from './assistant/window-memory.ts';
import { createProjectVoices } from './assistant/project-voices.ts';
import type { AssistantDesktop } from './assistant-brain/desktop.ts';
import type { AssistantBrainServices } from './assistant-brain/services.ts';
import { createSystemAlerter, silentAlerter } from './alerter.ts';
import { configFromEnvironment, LOOPBACK_HOST } from './config.ts';
import { createEventStore } from './event-store.ts';
import { buildServer } from './http.ts';
import { createLoopReader, loopReaderOptions } from './loops.ts';
import { createObservationServices } from './observation/observation-services.ts';
import { createFeatureSwitchboard } from './features.ts';
import { createLoopWatch, keepLoopsWatched } from './loop-watch.ts';
import { createPendingWatcher } from './pending-watcher.ts';
import { createScriptedProbe } from './scripted-probe.ts';
import { watchOwner } from './owner-watch.ts';
import { createAccessPolicy, loadOrCreateToken } from './security.ts';
import { announceService, withdrawService } from './service-file.ts';
import { createSetupCheck, setupCheckOptions } from './setup-check.ts';
import { assistantSettingsOf } from '@crowd-control/protocol';
import { Refused } from './errors.ts';
import { createSetupServices } from './setup-services.ts';
import { pythonRunner } from './skill-files.ts';
import { createWorkReader, workReaderOptions } from './work.ts';
import { WorkspaceManager } from './workspace-manager.ts';

const REPOSITORY = fileURLToPath(new URL('../../..', import.meta.url));
const ACCOUNT_REFRESH_MS = 1000 * 60 * 5; // 5 min
const PASTED_IMAGES_FOLDER = 'pasted-images';

const config = configFromEnvironment(process.env);
const token = loadOrCreateToken(config.dataDirectory);
const database = new Database(join(config.dataDirectory, 'crowd-control.sqlite'));
database.pragma('journal_mode = WAL');

const now = () => new Date();
const store = createEventStore(database, now);
const probe: AccountProbe =
  config.engine === 'scripted'
    ? createScriptedProbe(now, config.claudeConfigDirectory)
    : (await import('@crowd-control/account-probe')).createClaudeCodeProbe();
const accountFolders = createAccountFolders({
  root: join(config.dataDirectory, 'claude-accounts'),
  primaryConfigDirectory: config.claudeConfigDirectory,
});
const manager = new WorkspaceManager({
  store,
  probe,
  alerter: config.systemAlerts ? createSystemAlerter() : silentAlerter,
  accountFolders,
  newId: randomUUID,
  now,
});
const observation = createObservationServices({ config, manager, now });
const access = createAccessPolicy(token, {
  port: config.port,
  developmentOrigins: config.developmentOrigins,
});
let assistantBrain: AssistantBrainServices | null = null;
const runPython = pythonRunner(() => manager.snapshot().settings.skillsPython ?? config.python);
const loops = createLoopReader({ ...loopReaderOptions(config), run: runPython });
const work = createWorkReader({ ...workReaderOptions(config, now), run: runPython });
const setup = createSetupCheck({ ...setupCheckOptions(config, now), run: runPython });
const setupServices = createSetupServices({
  config,
  manager,
  store,
  setup,
  accountFolders,
  runPython,
  parentEnvironment: process.env,
  newId: randomUUID,
  now,
  assistantConversation: () =>
    assistantBrain === null
      ? Promise.reject(new Refused('The assistant runs in simulated mode here.'))
      : assistantBrain.handOver.commandFor(),
  projectConversation: (purpose) => {
    if (assistantBrain === null) throw new Refused('The assistant runs in simulated mode here.');
    return assistantBrain.projects.commandFor(purpose);
  },
});
const pendings = createPendingWatcher({ manager, work, loops, now });
const loopWatch = createLoopWatch({
  projects: () => Object.values(manager.snapshot().projects),
  onChange: (projectId, scope) => {
    manager.recordLoopChanged(projectId, scope);
    if (!features.running('pendingWatch')) return;
    void pendings.check(projectId, { collect: false }).catch(() => undefined);
  },
});
let voiceDesktop: AssistantDesktop | null = null;
if (config.assistant === 'native' && config.assistantBrain === 'real') {
  const { createAssistantBrainServices } = await import('./assistant-brain/services.ts');
  assistantBrain = createAssistantBrainServices({
    config,
    manager,
    store,
    loops,
    openTerminal: (purpose) => setupServices.terminals.open(purpose),
    host: () => assistant,
    now,
    newId: randomUUID,
    desktop: () => voiceDesktop,
    ...(config.assistantSimulation === 'voice-and-models'
      ? (await import('./assistant-brain/simulated-models.ts')).simulatedModels()
      : {}),
  });
}
const echoBrain =
  config.assistant === 'native' && config.assistantBrain === 'echo'
    ? (await import('@crowd-control/assistant-voice-pipeline')).createEchoBrain(() => [])
    : null;
const assistant = createAssistantHost({
  mode: config.assistant,
  browseRoot: config.browseRoot,
  fixedHome: config.assistantHome,
  ...(config.assistant === 'native'
    ? {
        startVoice: async (settings) => {
          const { startVoicePipeline } = await import('@crowd-control/assistant-voice-pipeline');
          const started = await startVoicePipeline({
            repository: REPOSITORY,
            dataDirectory: config.dataDirectory,
            settings,
            clock: realClock,
            ownerPid: process.pid,
            ...(config.helperWindowState === null ? {} : { windowState: config.helperWindowState }),
            ...(config.helperBinary === null
              ? {}
              : { helper: { mode: 'child' as const, binary: config.helperBinary } }),
          });
          if (!started.available) return started;
          voiceDesktop = started.desktop;
          return {
            available: true,
            voice: {
              ...started.pipeline,
              stop: async () => {
                voiceDesktop = null;
                await started.stop();
              },
            },
          };
        },
        faceAddress: () => ({
          url: `http://${LOOPBACK_HOST}:${String(config.port)}${ASSISTANT_WIDGET_PATH}`,
          token,
        }),
      }
    : {}),
  manager,
  store,
  newId: randomUUID,
  now,
  brain: echoBrain,
  ...(assistantBrain ? { brainFor: assistantBrain.brainFor } : {}),
  ...(config.assistantSimulation === 'voice-and-models' ? { scriptedVoice: true } : {}),
  ...(assistantBrain ? { takeUtterance: assistantBrain.flow.takeUtterance } : {}),
  takeBack: () => assistantBrain?.handOver.takeBack('asked') ?? false,
  projectVoices: createProjectVoices({ dataDirectory: config.dataDirectory }),
  windowMemory: createWindowMemory({ dataDirectory: config.dataDirectory }),
  attachmentsDirectory: join(config.dataDirectory, PASTED_IMAGES_FOLDER),
  ...(assistantBrain ? { openInClaudeCode: assistantBrain.handOver.open } : {}),
});
const server = await buildServer({
  config,
  access,
  store,
  manager,
  loops,
  setup,
  setupServices,
  pendings,
  observation,
  assistant,
  ...(assistantBrain ? { assistantBrain: assistantBrain.routes } : {}),
});
observation.hooks.refreshDelivery();

function startAssistant(): () => Promise<void> {
  void assistantBrain?.start().catch((error: unknown) => {
    process.stderr.write(`The assistant home could not be prepared: ${String(error)}\n`);
  });
  assistant.start();
  void assistantBrain
    ?.warm({
      name: assistantSettingsOf(manager.snapshot().settings).name,
      model: assistantSettingsOf(manager.snapshot().settings).model,
      persona: assistant.personaForTurn(),
    })
    .catch(() => undefined);
  const followedProjects = assistantBrain?.projects ?? null;
  const stopFollowingProjects =
    followedProjects === null
      ? () => undefined
      : observation.terminals.listen((raw) => {
          followedProjects.observed(raw);
        });
  const stopAnswering =
    followedProjects === null
      ? () => undefined
      : observation.answers.answerWith((raw, process) =>
          followedProjects.answerObserved(raw, { termProgram: process.termProgram }),
        );
  return async () => {
    stopFollowingProjects();
    stopAnswering();
    assistantBrain?.pause();
    await assistant.stop();
  };
}

function every(delayMs: number, task: () => void): () => void {
  const timer = setInterval(task, delayMs);
  timer.unref();
  return () => {
    clearInterval(timer);
  };
}

const features = createFeatureSwitchboard({
  settings: () => manager.snapshot().settings,
  pieces: {
    terminalWatch: observation.terminals.start,
    loopWatch: () =>
      keepLoopsWatched(loopWatch, {
        every,
        projectsChanged: (listener) =>
          store.subscribe((event) => {
            if (event.type === 'project.registered' || event.type === 'project.removed') {
              setImmediate(listener);
            }
          }),
      }),
    pendingWatch: config.watchesSources ? pendings.start : () => () => undefined,
    assistant: startAssistant,
  },
  warn: (message) => {
    process.stderr.write(`${message}\n`);
  },
});
store.subscribe((event) => {
  if (event.type === 'workspace.settings_changed') setImmediate(() => void features.sync());
});
void features.sync();
const usageTimer = setInterval(() => void manager.refreshAccounts(), ACCOUNT_REFRESH_MS);
usageTimer.unref();
void manager.refreshAccounts();

await server.listen({ host: LOOPBACK_HOST, port: config.port });
announceService(config.dataDirectory, {
  pid: process.pid,
  port: config.port,
  startedAt: now().toISOString(),
});
process.stdout.write(
  `Crowd Control is running (engine: ${config.engine}, assistant: ${config.assistant}).\nOpen: http://${LOOPBACK_HOST}:${config.port}/auth?token=${token}\n`,
);

let stopping = false;
async function stop(): Promise<void> {
  if (stopping) return;
  stopping = true;
  stopWatchingOwner();
  await features.stopAll();
  assistantBrain?.stop();
  clearInterval(usageTimer);
  withdrawService(config.dataDirectory, process.pid);
  setupServices.terminals.closeAll();
  await server.close();
  database.close();
}

function stopAndExit(): void {
  void stop().finally(() => {
    process.exit(0);
  });
}
const stopWatchingOwner =
  config.ownerPid === null
    ? () => undefined
    : watchOwner(config.ownerPid, { ownerGone: stopAndExit });
process.on('SIGINT', stopAndExit);
process.on('SIGTERM', stopAndExit);
