import { join } from 'node:path';
import { SESSION_COOKIE } from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import { type DaemonConfig, DEFAULT_PORT } from './config.ts';
import type { AssistantHost } from './assistant/assistant-host.ts';
import { buildServer } from './http.ts';
import { createLoopReader, loopReaderOptions } from './loops.ts';
import {
  createObservationServices,
  type ObservationServices,
} from './observation/observation-services.ts';
import { createPendingWatcher } from './pending-watcher.ts';
import { createAccessPolicy } from './security.ts';
import { createSetupCheck, setupCheckOptions } from './setup-check.ts';
import { createSetupServices, type SetupServicesOptions } from './setup-services.ts';
import { pythonRunner } from './skill-files.ts';
import type { TestBench } from './testing.ts';
import { createWorkReader, workReaderOptions } from './work.ts';
import type { WorkspaceManager } from './workspace-manager.ts';

export const TEST_TOKEN = 'a-token-that-is-long-enough-for-the-test-0123456789';
export const TEST_HOST = `127.0.0.1:${String(DEFAULT_PORT)}`;
export const TEST_ORIGIN = `http://${TEST_HOST}`;
export const SIGNED_IN = { host: TEST_HOST, cookie: `${SESSION_COOKIE}=${TEST_TOKEN}` };
export const FROM_THE_PANEL = { ...SIGNED_IN, origin: TEST_ORIGIN };

export interface TestServer {
  server: FastifyInstance;
  manager: WorkspaceManager;
  config: DaemonConfig;
  observation: ObservationServices;
}

export interface TestServerOptions {
  config?: Partial<DaemonConfig>;
  setup?: Partial<SetupServicesOptions> | false;
  now?: () => Date;
  assistant?: (manager: WorkspaceManager, config: DaemonConfig) => AssistantHost;
}

function testConfig(bench: TestBench, extra: Partial<DaemonConfig> = {}): DaemonConfig {
  return {
    port: DEFAULT_PORT,
    dataDirectory: join(bench.projectPath, 'data'),
    webDistDirectory: join(bench.projectPath, 'no-web-build'),
    developmentOrigins: [],
    engine: 'scripted',
    assistant: 'scripted',
    assistantBrain: 'real',
    assistantHome: null,
    assistantSimulation: 'off',
    helperBinary: null,
    helperWindowState: null,
    ownerPid: null,
    systemAlerts: false,
    watchesSources: false,
    browseRoot: bench.projectPath,
    personalSkillsDirectory: join(bench.projectPath, 'no-personal-skills'),
    claudeConfigDirectory: join(bench.projectPath, 'claude-home'),
    python: 'python3',
    ...extra,
  };
}

export async function startTestServer(
  bench: TestBench,
  options: TestServerOptions = {},
): Promise<TestServer> {
  const config = testConfig(bench, options.config);
  const now = options.now ?? (() => new Date());
  const manager = bench.newManager();
  const loops = createLoopReader(loopReaderOptions(config));
  const work = createWorkReader(workReaderOptions(config, now));
  const setup = createSetupCheck(setupCheckOptions(config, now));
  let nextId = 0;
  const observation = createObservationServices({ config, manager, now });
  observation.terminals.start();
  const server = await buildServer({
    config,
    access: createAccessPolicy(TEST_TOKEN, {
      port: config.port,
      developmentOrigins: config.developmentOrigins,
    }),
    store: bench.store,
    manager,
    now,
    loops,
    setup,
    pendings: createPendingWatcher({ manager, work, loops, now }),
    observation,
    ...(options.assistant ? { assistant: options.assistant(manager, config) } : {}),
    ...(options.setup === false
      ? {}
      : {
          setupServices: createSetupServices({
            config,
            manager,
            store: bench.store,
            setup,
            accountFolders: bench.accountFolders,
            runPython: pythonRunner('python3'),
            parentEnvironment: { PATH: '/usr/bin:/bin' },
            newId: () => `terminal-${String(++nextId)}`,
            now,
            runProgram: () => Promise.resolve(null),
            ...options.setup,
          }),
        }),
  });
  return { server, manager, config, observation };
}
