import type { Connector } from '@crowd-control/connector-kit';
import {
  type PlanResponse,
  type ProjectSources,
  SESSION_COOKIE,
  WORKSPACE_STREAM,
} from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { type DaemonConfig, DEFAULT_PORT } from './config.ts';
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
const TODAY = '2026-11-25';

const servers: FastifyInstance[] = [];

interface Service {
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

const notesConnector: Connector = {
  manifest: {
    id: 'notes',
    name: 'Notas pessoais',
    sources: [{ id: 'notes', name: 'Notas' }],
    capabilities: ['read'],
    pollIntervalSeconds: 120,
  },
  appliesTo: () => true,
  latest: () => ({
    states: { notes: { state: 'ok' } },
    items: [
      {
        id: 'notes:1',
        source: 'notes',
        kind: 'task',
        reference: 'N-1',
        title: 'Call the supplier back',
        url: 'https://notes.test/1',
        status: { raw: 'Aberta', category: 'todo' },
        parentId: null,
        updatedAt: null,
        due: null,
        boardKey: null,
      },
    ],
    removedIds: [],
    nextCursor: 'n1',
    readAt: '2026-11-25T11:00:00.000Z',
  }),
  sync: () => Promise.reject(new Error('the notes are offline')),
};

async function startService(
  options: { bench?: TestBench; project?: WorkProject; connectors?: Connector[] } = {},
): Promise<Service> {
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
    ...(options.connectors ? { planning: { connectors: options.connectors } } : {}),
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

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

function planOf(answer: { body: unknown }): PlanResponse {
  return answer.body as PlanResponse;
}

describe('who may read and change the plan', () => {
  it.each([
    ['GET', '/api/plan'],
    ['POST', '/api/plan/sync'],
    ['POST', '/api/plan/day'],
    ['POST', '/api/plan/estimate'],
  ] as const)('%s %s without the installation cookie is refused', async (method, path) => {
    const { request } = await startService();
    const answer = await request(method, path, {}, { cookie: '' });
    expect(answer.status).toBe(401);
  });

  it('a change to the plan from another site is refused and nothing is recorded', async () => {
    const { request, bench, projectId } = await startService();
    const answer = await request(
      'POST',
      '/api/plan/day',
      { day: TODAY, itemKeys: [`${projectId}/skills-bridge/tasks:SHOP-3`] },
      { origin: 'https://evil.example' },
    );
    expect(answer.status).toBe(403);
    expect(
      bench.store
        .readStream(WORKSPACE_STREAM, 0)
        .filter((event) => event.type === 'plan.day_ordered'),
    ).toEqual([]);
  });

  it('the sources of a project without the cookie are refused', async () => {
    const { request, projectId } = await startService();
    const answer = await request('GET', `/api/projects/${projectId}/sources`, undefined, {
      cookie: '',
    });
    expect(answer.status).toBe(401);
  });
});

describe('the sources of a project', () => {
  it('after a read, the bridge lists the board and the reviews with their items', async () => {
    const { request, projectId } = await startService();
    const answer = await request('POST', `/api/projects/${projectId}/sources/sync`);
    const read = answer.body as ProjectSources;
    expect(answer.status).toBe(200);
    expect(read.connectors.map((connector) => connector.sources)).toEqual([
      [
        { id: 'tasks', name: 'Board', state: { state: 'ok' } },
        { id: 'code', name: 'Revisões', state: { state: 'ok' } },
      ],
    ]);
    expect(read.items.map((item) => item.key)).toContain(`${projectId}/skills-bridge/tasks:SHOP-3`);
  });

  it('a source that fails keeps the items of its last read, with the failure on it', async () => {
    const { request, projectId, project } = await startService();
    await request('POST', `/api/projects/${projectId}/sources/sync`);
    project.mark('collect-fails');
    const read = (await request('POST', `/api/projects/${projectId}/sources/sync`))
      .body as ProjectSources;
    expect(read.connectors[0]?.sources.map((source) => source.state?.state)).toEqual([
      'ok',
      'error',
    ]);
    expect(read.items.map((item) => item.reference)).toEqual(['SHOP-3', 'SHOP-2', '#12', '#9']);
  });
});

describe('the plan', () => {
  it('an item planned for a day and estimated is still there after the service restarts', async () => {
    const first = await startService();
    await first.request('POST', '/api/plan/sync');
    const itemKey = `${first.projectId}/skills-bridge/tasks:SHOP-3`;
    await first.request('POST', '/api/plan/day', { day: TODAY, itemKeys: [itemKey] });
    await first.request('POST', '/api/plan/estimate', { itemKey, minutes: 90 });

    const again = await startService({ bench: first.bench, project: first.project });
    const plan = planOf(await again.request('GET', '/api/plan')).plan;
    expect(plan).toEqual({ days: { [TODAY]: [itemKey] }, estimates: { [itemKey]: 90 } });
  });

  it('an item of a project that is not registered is refused', async () => {
    const { request } = await startService();
    const answer = await request('POST', '/api/plan/day', {
      day: TODAY,
      itemKeys: ['elsewhere/skills-bridge/tasks:X-1'],
    });
    expect(answer.status).toBe(400);
  });

  it('a day that is not a date is refused', async () => {
    const { request, projectId } = await startService();
    const answer = await request('POST', '/api/plan/day', {
      day: 'tomorrow',
      itemKeys: [`${projectId}/skills-bridge/tasks:SHOP-3`],
    });
    expect(answer.status).toBe(400);
  });

  it('a new connector shows its items and its state in the plan with no other change', async () => {
    const { request } = await startService({ connectors: [notesConnector] });
    const view = planOf(await request('GET', '/api/plan'));
    expect(view.items.map((item) => [item.connector, item.title])).toEqual([
      ['notes', 'Call the supplier back'],
    ]);
    const synced = planOf(await request('POST', '/api/plan/sync'));
    expect(synced.projects[0]?.connectors[0]?.sources[0]?.state).toEqual({
      state: 'error',
      message: 'the notes are offline',
    });
    expect(synced.items.map((item) => item.title)).toEqual(['Call the supplier back']);
  });

  it('the time worked on a card is the time of the turns of the sessions that cite it', async () => {
    const { request, manager, projectId, bench } = await startService();
    await request('POST', '/api/plan/sync');
    const { sessionId } = manager.createRequest({
      projectId,
      text: 'Finish SHOP-3 today',
      target: { kind: 'new' },
      priority: 'next',
      attachments: [],
    });
    bench.fake.latest().options.handlers.onEvent({
      type: 'turn.finished',
      payload: {
        sessionId,
        outcome: 'success',
        isError: false,
        result: 'done',
        costUsd: 0.1,
        durationMs: 25 * 60_000,
        turns: 3,
        inputTokens: 10,
        outputTokens: 20,
      },
    });
    const view = planOf(await request('GET', '/api/plan'));
    expect(view.items.find((item) => item.reference === 'SHOP-3')?.workedMinutes).toBe(25);
    expect(view.projects[0]?.typical).toEqual({ minutes: 25, measuredItems: 1 });
  });
});
