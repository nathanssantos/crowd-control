import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SESSION_COOKIE } from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { type DaemonConfig, DEFAULT_PORT } from './config.ts';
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
