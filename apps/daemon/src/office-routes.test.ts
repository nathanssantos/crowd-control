import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SESSION_COOKIE } from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { type DaemonConfig, DEFAULT_PORT } from './config.ts';
import { createFleetServices } from './fleet/fleet-services.ts';
import { buildServer } from './http.ts';
import { createLoopReader, loopReaderOptions } from './loops.ts';
import { createPendingWatcher } from './pending-watcher.ts';
import { createAccessPolicy } from './security.ts';
import { createSetupCheck, setupCheckOptions } from './setup-check.ts';
import { createTestBench, type TestBench } from './testing.ts';
import { createWorkReader, workReaderOptions } from './work.ts';

const TOKEN = 'a-token-that-is-long-enough-for-the-test-0123456789';
const HOST = `127.0.0.1:${String(DEFAULT_PORT)}`;
const SIGNED_IN = { host: HOST, cookie: `${SESSION_COOKIE}=${TOKEN}` };
const FROM_THE_PANEL = { ...SIGNED_IN, origin: `http://${HOST}` };
const FIXTURE_SKILL = fileURLToPath(new URL('../fixtures/setup-project', import.meta.url));

let server: FastifyInstance | undefined;

async function startService(): Promise<{ bench: TestBench; base: string }> {
  const bench = createTestBench();
  const config: DaemonConfig = {
    port: DEFAULT_PORT,
    dataDirectory: join(bench.projectPath, 'data'),
    webDistDirectory: `${bench.projectPath}/no-web-build`,
    developmentOrigins: [],
    engine: 'scripted',
    systemAlerts: false,
    watchesSources: false,
    browseRoot: bench.projectPath,
    personalSkillsDirectory: `${bench.projectPath}/no-personal-skills`,
    claudeConfigDirectory: `${bench.projectPath}/claude-home`,
    python: 'python3',
  };
  const manager = bench.newManager();
  const loops = createLoopReader(loopReaderOptions(config));
  const work = createWorkReader(workReaderOptions(config, () => new Date()));
  server = await buildServer({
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
  const { id } = manager.registerProject(bench.projectPath, 'Shop');
  return { bench, base: `/api/projects/${id}` };
}

afterEach(async () => {
  await server?.close();
  server = undefined;
});

describe('the permission policy over the api', () => {
  it('answers what the project declares, to a signed-in panel only', async () => {
    const { bench, base } = await startService();
    mkdirSync(join(bench.projectPath, '.claude'), { recursive: true });
    writeFileSync(
      join(bench.projectPath, '.claude', 'crowd-control.json'),
      JSON.stringify({ permissions: { initialMode: 'plan', deny: ['WebFetch'] } }),
    );
    const read = await server?.inject({ url: `${base}/permission-policy`, headers: SIGNED_IN });
    expect(read?.statusCode).toBe(200);
    expect(read?.json()).toEqual({
      declared: true,
      initialMode: 'plan',
      deny: ['WebFetch'],
      problems: [],
    });
    const stranger = await server?.inject({
      url: `${base}/permission-policy`,
      headers: { host: HOST },
    });
    expect(stranger?.statusCode).toBe(401);
  });

  it('a project the panel does not know has no policy', async () => {
    await startService();
    const read = await server?.inject({
      url: '/api/projects/missing/permission-policy',
      headers: SIGNED_IN,
    });
    expect(read?.statusCode).toBe(404);
  });
});

describe('the adapter over the api', () => {
  async function withSchema() {
    const service = await startService();
    cpSync(FIXTURE_SKILL, join(service.bench.projectPath, '.claude', 'skills', 'setup-project'), {
      recursive: true,
    });
    return service;
  }

  it('reads the file and its schema, previews and writes what the panel sends', async () => {
    const { bench, base } = await withSchema();
    const read = await server?.inject({ url: `${base}/adapter`, headers: SIGNED_IN });
    expect(read?.json()).toMatchObject({
      file: '.claude/projeto.json',
      current: null,
      version: null,
    });
    const values = { project: 'shop' };
    const preview = await server?.inject({
      method: 'POST',
      url: `${base}/adapter/preview`,
      headers: FROM_THE_PANEL,
      payload: { values },
    });
    expect(preview?.json()).toEqual({
      text: '{\n  "project": "shop"\n}\n',
      keptKeys: [],
      invalid: [],
    });
    const written = await server?.inject({
      method: 'POST',
      url: `${base}/adapter`,
      headers: FROM_THE_PANEL,
      payload: { values, version: null },
    });
    expect(written?.statusCode).toBe(200);
    expect(readFileSync(join(bench.projectPath, '.claude', 'projeto.json'), 'utf8')).toBe(
      '{\n  "project": "shop"\n}\n',
    );
  });

  it('a write over a file that changed answers conflict, and one from another site is refused', async () => {
    const { bench, base } = await withSchema();
    writeFileSync(join(bench.projectPath, '.claude', 'projeto.json'), '{"project":"other"}');
    const stale = await server?.inject({
      method: 'POST',
      url: `${base}/adapter`,
      headers: FROM_THE_PANEL,
      payload: { values: { project: 'shop' }, version: null },
    });
    expect(stale?.statusCode).toBe(409);
    const foreign = await server?.inject({
      method: 'POST',
      url: `${base}/adapter`,
      headers: { ...SIGNED_IN, origin: 'https://evil.example' },
      payload: { values: { project: 'shop' }, version: null },
    });
    expect(foreign?.statusCode).toBe(403);
    expect(readFileSync(join(bench.projectPath, '.claude', 'projeto.json'), 'utf8')).toBe(
      '{"project":"other"}',
    );
  });
});
