import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HAND_OVER_TOOL, SESSION_COOKIE, type WorkItemResponse } from '@crowd-control/protocol';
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
import { createWorkProject, FIXTURE_TOKEN, type WorkProject } from './work-fixtures.ts';
import { createWorkReader, workReaderOptions } from './work.ts';
import { createFleetServices } from './fleet/fleet-services.ts';

const TOKEN = 'a-token-that-is-long-enough-for-the-test-0123456789';
const HOST = `127.0.0.1:${String(DEFAULT_PORT)}`;
const ORIGIN = `http://${HOST}`;
const SIGNED_IN = { host: HOST, cookie: `${SESSION_COOKIE}=${TOKEN}` };
const FIXTURE_LOOP_SKILL = fileURLToPath(new URL('../fixtures/workflow-loop', import.meta.url));
const FIXTURE_LEDGER = fileURLToPath(new URL('../fixtures/loops/epic-9.md', import.meta.url));

let server: FastifyInstance | undefined;

interface Service {
  bench: TestBench;
  manager: SessionManager;
  project: WorkProject;
  base: string;
  get: (path: string, headers?: Record<string, string>) => Promise<Answer>;
  post: (path: string, payload?: object, headers?: Record<string, string>) => Promise<Answer>;
}

interface Answer {
  status: number;
  body: unknown;
}

async function startService(): Promise<Service> {
  const bench = createTestBench();
  const project = createWorkProject();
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
  const started = await buildServer({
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
  });
  server = started;
  const { id } = manager.registerProject(project.path, 'Shop');
  const answer = async (
    method: 'GET' | 'POST',
    path: string,
    headers: Record<string, string>,
    payload?: object,
  ): Promise<Answer> => {
    const response = await started.inject({
      method,
      url: path,
      headers,
      ...(payload === undefined ? {} : { payload }),
    });
    return { status: response.statusCode, body: response.json() };
  };
  return {
    bench,
    manager,
    project,
    base: `/api/projects/${id}`,
    get: (path, headers = SIGNED_IN) => answer('GET', path, headers),
    post: (path, payload, headers = { ...SIGNED_IN, origin: ORIGIN }) =>
      answer('POST', path, headers, payload),
  };
}

afterEach(async () => {
  await server?.close();
  server = undefined;
});

describe('who may read and move a card', () => {
  it.each([
    ['GET', '/work/board'],
    ['GET', '/work/actions'],
    ['GET', '/work/items/SHOP-3'],
    ['GET', '/work/items/SHOP-3/hours'],
    ['GET', '/deliveries'],
    ['POST', '/work/items/SHOP-3/move/check'],
    ['POST', '/work/items/SHOP-3/move'],
    ['POST', '/deliveries/measure'],
    ['POST', '/loops/epic-9/pause'],
    ['POST', '/loops/epic-9/resume'],
    ['POST', '/loops/epic-9/mode'],
  ])('%s %s without the installation cookie is refused', async (method, path) => {
    const { base, get, post } = await startService();
    const withoutCookie = { host: HOST, origin: ORIGIN };
    const answer =
      method === 'GET'
        ? await get(base + path, withoutCookie)
        : await post(base + path, {}, withoutCookie);
    expect(answer.status).toBe(401);
  });

  it.each(['/work/items/SHOP-3/move', '/deliveries/measure', '/loops/epic-9/resume'])(
    'POST %s from another site is refused even with the cookie',
    async (path) => {
      const { base, post, project } = await startService();
      const answer = await post(
        base + path,
        { from: 'ready to start', to: 'development' },
        { ...SIGNED_IN, origin: 'https://evil.example' },
      );
      expect(answer.status).toBe(403);
      expect(existsSync(join(project.path, '.claude', 'board-state.json'))).toBe(false);
    },
  );

  it('a project the panel does not know has no board', async () => {
    const { get } = await startService();
    expect((await get('/api/projects/nope/work/board')).status).toBe(404);
  });
});

describe('moving a card over the api', () => {
  const move = { from: 'ready to start', to: 'development' };

  it('moves it, shows the status read back in the next reading, and leaves a record', async () => {
    const { base, get, post, bench } = await startService();
    await post(`${base}/work/refresh`);
    expect((await post(`${base}/work/items/SHOP-3/move/check`, move)).body).toMatchObject({
      state: 'allowed',
    });
    const moved = await post(`${base}/work/items/SHOP-3/move`, move);
    expect(moved).toMatchObject({ status: 200, body: { state: 'moved', status: 'development' } });

    const { snapshot } = (await get(`${base}/work`)).body as {
      snapshot: { items: { key: string; status: string }[] };
    };
    expect(snapshot.items.find((item) => item.key === 'SHOP-3')?.status).toBe('development');
    expect(
      bench.store.readAfter(0).filter((event) => event.type === 'board.card_moved'),
    ).toMatchObject([
      {
        stream: 'workspace',
        payload: { key: 'SHOP-3', from: 'ready to start', to: 'development', reached: true },
      },
    ]);
  });

  it.each([{}, { from: 'a' }, { from: '', to: 'b' }, { from: 'a', to: 'x'.repeat(200) }])(
    'a move without a from and a to is refused: %j',
    async (payload) => {
      const { base, post } = await startService();
      expect((await post(`${base}/work/items/SHOP-3/move`, payload)).status).toBe(400);
    },
  );

  it('a key that would reach another address of the board is not found', async () => {
    const { base, post } = await startService();
    const key = encodeURIComponent('../team');
    expect((await post(`${base}/work/items/${key}/move`, move)).status).toBe(404);
  });
});

describe('a card over the api', () => {
  it('brings the sessions deliverables through the requests that cite it', async () => {
    const { base, get, post, manager, bench } = await startService();
    await post(`${base}/work/refresh`);
    const projectId = base.split('/').at(-1) ?? '';
    const { sessionId } = manager.createRequest({
      projectId,
      text: 'Finish SHOP-3',
      target: { kind: 'new' },
      priority: 'next',
      attachments: [],
    });
    const session = bench.fake.latest();
    session.options.handlers.onEvent({
      type: 'tool.started',
      payload: {
        sessionId,
        toolUseId: 'tool-1',
        agentToolUseId: null,
        name: HAND_OVER_TOOL,
        input: { title: 'The report', url: 'https://example.test/report' },
      },
    });
    session.options.handlers.onEvent({
      type: 'tool.finished',
      payload: {
        sessionId,
        toolUseId: 'tool-1',
        isError: false,
        output: '',
        truncated: false,
        structured: null,
      },
    });
    const { item } = (await get(`${base}/work/items/SHOP-3`)).body as WorkItemResponse;
    expect(item).toMatchObject({ fromTheBoard: true, card: { key: 'SHOP-3' } });
    expect(item.reviews.map((review) => review.number)).toEqual([12]);
    expect(item.deliverables).toMatchObject([
      { sessionId, title: 'The report', url: 'https://example.test/report' },
    ]);
  });

  it('the hours come apart, so a slow tracker never holds the card', async () => {
    const { base, get } = await startService();
    expect((await get(`${base}/work/items/SHOP-3/hours`)).body).toMatchObject({
      available: true,
      totalHours: 2.25,
    });
  });

  it('a card nobody knows is not found', async () => {
    const { base, get } = await startService();
    expect((await get(`${base}/work/items/SHOP-99`)).status).toBe(404);
  });

  it('a tracker that refuses answers with its reason', async () => {
    const { base, get, project } = await startService();
    project.mark('hours-refused');
    expect(await get(`${base}/work/items/SHOP-3/hours`)).toMatchObject({
      status: 502,
      body: { message: 'projeto.json sem o bloco time_tracking' },
    });
  });
});

describe('the actions and the deliveries over the api', () => {
  it('the actions come from the file of the project', async () => {
    const { base, get, project } = await startService();
    expect((await get(`${base}/work/actions`)).body).toEqual({
      declared: false,
      actions: [],
      problems: [],
    });
    writeFileSync(
      join(project.path, '.claude', 'crowd-control.json'),
      JSON.stringify({ actions: [{ label: 'Implementar', request: '/implement {key}' }] }),
    );
    expect((await get(`${base}/work/actions`)).body).toMatchObject({
      declared: true,
      actions: [{ label: 'Implementar' }],
    });
  });

  it('the deliveries are only measured when the person asks', async () => {
    const { base, get, post } = await startService();
    expect((await get(`${base}/deliveries`)).body).toEqual({ available: true, snapshot: null });
    const measured = await post(`${base}/deliveries/measure`);
    expect(measured.body).toMatchObject({ snapshot: { deliveries: [{ review: '12' }, {}, {}] } });
    expect((await get(`${base}/deliveries`)).body).toEqual(measured.body);
  });
});

describe('a loop over the api', () => {
  async function withLoop(): Promise<Service> {
    const service = await startService();
    const claude = join(service.project.path, '.claude');
    cpSync(FIXTURE_LOOP_SKILL, join(claude, 'skills', 'workflow-loop'), { recursive: true });
    mkdirSync(join(claude, 'loops'), { recursive: true });
    cpSync(FIXTURE_LEDGER, join(claude, 'loops', 'epic-9.md'));
    return service;
  }

  it('is paused, resumed and given another mode', async () => {
    const { base, post } = await withLoop();
    const mode = await post(`${base}/loops/epic-9/mode`, { mode: 'economic' });
    expect(mode.body).toMatchObject({ ledger: { mode: 'economic' } });
    const paused = await post(`${base}/loops/epic-9/pause`, { question: 'Which tax rule?' });
    expect(paused.body).toMatchObject({ ledger: { status: 'PAUSED' } });
    const resumed = await post(`${base}/loops/epic-9/resume`);
    expect(resumed.body).toMatchObject({ ledger: { status: 'RUNNING' } });
  });

  it.each(['', '   ', 'a | b', 'a\nb', 'x'.repeat(301)])(
    'a question that would break the table of the ledger is refused: %j',
    async (question) => {
      const { base, post } = await withLoop();
      expect((await post(`${base}/loops/epic-9/pause`, { question })).status).toBe(400);
    },
  );

  it('a mode that is not a plain word never reaches the skill', async () => {
    const { base, post } = await withLoop();
    expect((await post(`${base}/loops/epic-9/mode`, { mode: 'a b; c' })).status).toBe(400);
  });
});

describe('the key of the board', () => {
  function everyFileIn(directory: string): string[] {
    if (!existsSync(directory)) return [];
    return readdirSync(directory, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => readFileSync(join(entry.parentPath, entry.name), 'latin1'));
  }

  it('is in no answer, no event and no file of the panel, whatever the board says', async () => {
    const { base, get, post, bench, project } = await startService();
    const said: unknown[] = [];
    const ask = async (answer: Promise<Answer>) => said.push(await answer);
    await ask(post(`${base}/work/refresh`));
    await ask(get(`${base}/work/board`));
    await ask(get(`${base}/work/items/SHOP-3`));
    await ask(get(`${base}/work/items/SHOP-3/hours`));
    await ask(
      post(`${base}/work/items/SHOP-3/move`, { from: 'ready to start', to: 'development' }),
    );
    await ask(post(`${base}/deliveries/measure`));
    project.mark('board-broken');
    await ask(get(`${base}/work/items/SHOP-3`));
    project.adapt({ tasks: { provider: 'claimable' } });
    await ask(post(`${base}/work/items/SHOP-3/move`, { from: 'development', to: 'backlog' }));
    await ask(
      post(`${base}/work/items/SHOP-2/move/check`, { from: 'ready to start', to: 'development' }),
    );
    expect(JSON.stringify(said)).toContain('•••');
    expect(JSON.stringify(said)).not.toContain(FIXTURE_TOKEN);
    expect(JSON.stringify(bench.store.readAfter(0))).not.toContain(FIXTURE_TOKEN);
    for (const content of everyFileIn(project.dataDirectory)) {
      expect(content).not.toContain(FIXTURE_TOKEN);
    }
  });
});
