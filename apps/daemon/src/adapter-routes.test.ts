import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { FROM_THE_PANEL, SIGNED_IN, startTestServer } from './server-testing.ts';
import { createTestBench, type TestBench } from './testing.ts';

const FIXTURE_SKILL = fileURLToPath(new URL('../fixtures/setup-project', import.meta.url));

let server: FastifyInstance | undefined;

async function startService(): Promise<{ bench: TestBench; base: string }> {
  const bench = createTestBench();
  const started = await startTestServer(bench, { setup: false });
  server = started.server;
  const { id } = started.manager.registerProject(bench.projectPath, 'Shop');
  return { bench, base: `/api/projects/${id}` };
}

afterEach(async () => {
  await server?.close();
  server = undefined;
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
