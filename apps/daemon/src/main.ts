import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { claudeCodeRuntime } from '@crowd-control/agent-runtime';
import { createScriptedRuntime } from '@crowd-control/agent-runtime-scripted';
import Database from 'better-sqlite3';
import { createAccountFolders } from './account-folders.ts';
import { createSystemAlerter, silentAlerter } from './alerter.ts';
import { createAttachmentStore } from './attachments.ts';
import { configFromEnvironment, LOOPBACK_HOST } from './config.ts';
import { createEventStore } from './event-store.ts';
import { createFleetServices } from './fleet/fleet-services.ts';
import { buildServer } from './http.ts';
import { createLiveBroadcast } from './live-broadcast.ts';
import { createLoopFinishWatcher } from './loop-finish-watcher.ts';
import { createLoopReader, loopReaderOptions } from './loops.ts';
import { createPendingWatcher } from './pending-watcher.ts';
import { createAccessPolicy, loadOrCreateToken } from './security.ts';
import { announceService, withdrawService } from './service-file.ts';
import { SessionManager } from './session-manager.ts';
import { createSetupCheck, setupCheckOptions } from './setup-check.ts';
import { createSetupServices } from './setup-services.ts';
import { pythonRunner } from './skill-files.ts';
import { spawnNodePty } from './pty.ts';
import { createWorkReader, workReaderOptions } from './work.ts';

const ACCOUNT_REFRESH_MS = 1000 * 60 * 5; // 5 min

const config = configFromEnvironment(process.env);
const token = loadOrCreateToken(config.dataDirectory);
const database = new Database(join(config.dataDirectory, 'crowd-control.sqlite'));
database.pragma('journal_mode = WAL');

const now = () => new Date();
const store = createEventStore(database, now);
const attachments = createAttachmentStore(database, join(config.dataDirectory, 'attachments'));
const live = createLiveBroadcast();
const runtime = config.engine === 'scripted' ? createScriptedRuntime() : claudeCodeRuntime;
const accountFolders = createAccountFolders({
  root: join(config.dataDirectory, 'claude-accounts'),
  primaryConfigDirectory: config.claudeConfigDirectory,
});
const manager = new SessionManager({
  store,
  runtime,
  alerter: config.systemAlerts ? createSystemAlerter() : silentAlerter,
  accountFolders,
  publishLive: live.publish,
  readAttachment: attachments.stored,
  flushLive: live.flush,
  newId: randomUUID,
  now,
});
const fleet = createFleetServices({ config, manager, runtime, now });
const access = createAccessPolicy(token, config.port, config.developmentOrigins);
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
  spawnPty: spawnNodePty,
  parentEnvironment: process.env,
  newId: randomUUID,
  now,
});
const pendings = createPendingWatcher({ manager, work, loops, now });
const loopFinishes = createLoopFinishWatcher({
  loops,
  now,
  projectOfSession: (sessionId) => manager.projectOfSession(sessionId),
  recorded: (projectId, scope, endedAt) => manager.loopFinishRecorded(projectId, scope, endedAt),
  record: (sessionId, loop) => {
    manager.recordLoopFinished(sessionId, loop);
  },
});
store.subscribe((event) => {
  loopFinishes.observe(event);
});
const server = await buildServer({
  config,
  access,
  store,
  manager,
  attachments,
  live,
  loops,
  work,
  setup,
  setupServices,
  pendings,
  fleet,
  planning: { runtime },
});
fleet.hooks.refreshDelivery();
const stopWatchingTerminals = fleet.terminals.start();
const stopWatching = config.watchesSources ? pendings.start() : () => undefined;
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
  `Crowd Control is running (engine: ${config.engine}).\nOpen: http://${LOOPBACK_HOST}:${config.port}/auth?token=${token}\n`,
);

let stopping = false;
async function stop(): Promise<void> {
  if (stopping) return;
  stopping = true;
  stopWatching();
  stopWatchingTerminals();
  clearInterval(usageTimer);
  withdrawService(config.dataDirectory, process.pid);
  setupServices.terminals.closeAll();
  manager.shutdown();
  await server.close();
  database.close();
}

process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
