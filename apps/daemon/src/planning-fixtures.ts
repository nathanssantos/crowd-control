import type { Connector } from '@crowd-control/connector-kit';
import { SESSION_COOKIE } from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import { type DaemonConfig, DEFAULT_PORT } from './config.ts';
import { createFleetServices } from './fleet/fleet-services.ts';
import { buildServer } from './http.ts';
import { createLoopReader, loopReaderOptions } from './loops.ts';
import { createPendingWatcher } from './pending-watcher.ts';
import { createAccessPolicy } from './security.ts';
import type { SessionManager } from './session-manager.ts';
import { createSetupCheck, setupCheckOptions } from './setup-check.ts';
import { createTestBench, type TestBench } from './testing.ts';
import { createWorkProject, type WorkProject } from './work-fixtures.ts';
import { createWorkReader, workReaderOptions } from './work.ts';

const TOKEN = 'a-token-that-is-long-enough-for-the-test-0123456789';
const HOST = `127.0.0.1:${String(DEFAULT_PORT)}`;
const ORIGIN = `http://${HOST}`;
const SIGNED_IN = { host: HOST, cookie: `${SESSION_COOKIE}=${TOKEN}` };

const servers: FastifyInstance[] = [];

export async function closePlanningServices(): Promise<void> {
  await Promise.all(servers.splice(0).map((server) => server.close()));
}

export interface PlanningService {
  bench: TestBench;
  manager: SessionManager;
  project: WorkProject;
  projectId: string;
  request: (
    method: 'GET' | 'POST',
    path: string,
    payload?: object,
    headers?: object,
  ) => Promise<{
    status: number;
    body: unknown;
  }>;
}

const SERVICE_NOW = () => new Date('2026-11-25T18:00:00.000Z');

export async function startPlanningService(
  options: {
    bench?: TestBench;
    project?: WorkProject;
    connectors?: Connector[];
    now?: () => Date;
  } = {},
): Promise<PlanningService> {
  const bench = options.bench ?? createTestBench();
  const project = options.project ?? createWorkProject();
  const config: DaemonConfig = {
    port: DEFAULT_PORT,
    dataDirectory: project.dataDirectory,
    webDistDirectory: `${bench.projectPath}/no-web-build`,
    developmentOrigins: [],
    engine: 'scripted',
    systemAlerts: false,
    watchesSources: false,
    browseRoot: bench.projectPath,
    personalSkillsDirectory: project.personalSkillsDirectory,
    claudeConfigDirectory: `${bench.projectPath}/claude-home`,
    python: 'python3',
  };
  const manager = bench.newManager();
  const loops = createLoopReader(loopReaderOptions(config));
  const work = createWorkReader(workReaderOptions(config, () => new Date()));
  const server = await buildServer({
    config,
    access: createAccessPolicy(TOKEN, DEFAULT_PORT, []),
    store: bench.store,
    manager,
    attachments: bench.attachments,
    live: bench.live,
    loops,
    work,
    pendings: createPendingWatcher({ manager, work, loops, now: () => new Date() }),
    setup: createSetupCheck(setupCheckOptions(config, () => new Date())),
    fleet: createFleetServices({
      config,
      manager,
      runtime: bench.fake.runtime,
      now: () => new Date(),
    }),
    planning: {
      now: options.now ?? SERVICE_NOW,
      runtime: bench.fake.runtime,
      ...(options.connectors ? { connectors: options.connectors } : {}),
    },
  });
  servers.push(server);
  const known = Object.values(manager.snapshot().projects).find(
    (each) => each.path === project.path,
  );
  const projectId = known?.id ?? manager.registerProject(project.path, 'Shop').id;
  return {
    bench,
    manager,
    project,
    projectId,
    request: async (method, path, payload, headers) => {
      const response = await server.inject({
        method,
        url: path,
        headers: { ...SIGNED_IN, ...(method === 'POST' ? { origin: ORIGIN } : {}), ...headers },
        ...(payload === undefined ? {} : { payload }),
      });
      return { status: response.statusCode, body: response.json() };
    },
  };
}
