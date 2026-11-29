import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FROM_THE_PANEL,
  SIGNED_IN,
  startTestServer,
  TEST_HOST,
  TEST_ORIGIN,
} from './server-testing.ts';
import { SHOP_ADAPTER, shopProject } from './testing/shop-project.ts';
import { createTestBench, TEST_DATABASE_FILE, type TestBench } from './testing.ts';

const SECRET = 'typed-secret-7d41e0b2';

interface Started {
  server: FastifyInstance;
  bench: TestBench;
  projectId: string;
  projectPath: string;
}

let running: FastifyInstance | undefined;

async function start(projectPath = shopProject()): Promise<Started> {
  const bench = createTestBench({ databaseOnDisk: true });
  const { server, manager } = await startTestServer(bench);
  running = server;
  const { id } = manager.registerProject(projectPath, 'Shop');
  return { server, bench, projectId: id, projectPath };
}

afterEach(async () => {
  await running?.close();
  running = undefined;
  vi.restoreAllMocks();
});

function post(server: FastifyInstance, url: string, payload?: object, headers = FROM_THE_PANEL) {
  return server.inject({ method: 'POST', url, headers, ...(payload ? { payload } : {}) });
}

function eventsOf(bench: TestBench, type: string) {
  return bench.store.readAfter(0).filter((event) => event.type === type);
}

const SETUP_FIX_ADAPTER = {
  ...SHOP_ADAPTER,
  fixture_fixes: { gh: 'gh auth login', tricky: 'gh auth login; echo no' },
};

describe('who may use the setup', () => {
  it.each([
    ['GET', '/api/projects/p1/setup'],
    ['POST', '/api/projects/p1/setup/keys/BOARD_API_TOKEN'],
    ['POST', '/api/projects/p1/setup/identity'],
    ['POST', '/api/projects/p1/setup/notes'],
    ['GET', '/api/projects/p1/connections'],
    ['POST', '/api/projects/p1/connections/check'],
    ['POST', '/api/machine-check'],
    ['POST', '/api/machine/python'],
    ['POST', '/api/machine/projects-folder'],
    ['GET', '/api/terminals'],
    ['POST', '/api/terminals'],
    ['GET', '/api/terminals/terminal-1'],
    ['POST', '/api/terminals/terminal-1/closed'],
  ] as const)('%s %s asks for the cookie and refuses another host', async (method, url) => {
    const { server } = await start();
    const withoutCookie = await server.inject({ method, url, headers: { host: TEST_HOST } });
    expect(withoutCookie.statusCode).toBe(401);
    const otherHost = await server.inject({
      method,
      url,
      headers: { ...FROM_THE_PANEL, host: 'evil.example' },
    });
    expect(otherHost.statusCode).toBe(403);
    const otherSite = await server.inject({
      method: 'POST',
      url,
      headers: { ...SIGNED_IN, origin: 'https://evil.example' },
    });
    expect(otherSite.statusCode).toBe(403);
  });

  it.each([
    ['without the cookie', { host: TEST_HOST, origin: TEST_ORIGIN }],
    ['addressed to another host', { ...FROM_THE_PANEL, host: 'evil.example' }],
  ])('the command of a terminal is not handed out %s', async (_who, headers) => {
    const { server, projectId } = await start(shopProject({ adapter: SETUP_FIX_ADAPTER }));
    const opened = await post(server, '/api/terminals', {
      purpose: { kind: 'setup_fix', projectId, item: 'gh' },
    });
    const { terminalId } = opened.json<{ terminalId: string }>();
    const stranger = await server.inject({ url: `/api/terminals/${terminalId}`, headers });
    expect(stranger.body).not.toContain('gh auth login');
    const owner = await server.inject({ url: `/api/terminals/${terminalId}`, headers: SIGNED_IN });
    expect(owner.json()).toMatchObject({ command: 'gh auth login' });
  });
});

describe('the terminal over the api', () => {
  it('the command the skill proposed is born in the service, fetched once by its id and audited', async () => {
    const { server, projectId, projectPath } = await start(
      shopProject({ adapter: SETUP_FIX_ADAPTER }),
    );
    const opened = await post(server, '/api/terminals', {
      purpose: { kind: 'setup_fix', projectId, item: 'gh' },
    });
    const expected = { terminalId: 'terminal-1', command: 'gh auth login', directory: projectPath };
    expect(opened.json()).toEqual(expected);
    const fetched = await server.inject({ url: '/api/terminals/terminal-1', headers: SIGNED_IN });
    expect(fetched.json()).toEqual(expected);
    const again = await server.inject({ url: '/api/terminals/terminal-1', headers: SIGNED_IN });
    expect(again.statusCode).toBe(404);

    const ended = await post(server, '/api/terminals/terminal-1/closed', {
      end: 'exited',
      exitCode: 4,
    });
    expect(ended.statusCode).toBe(204);
    const audit = await server.inject({ url: '/api/terminals', headers: SIGNED_IN });
    expect(audit.json()).toMatchObject({
      openings: [
        {
          terminalId: 'terminal-1',
          command: 'gh auth login',
          purpose: { kind: 'setup_fix', projectId, item: 'gh' },
          end: 'exited',
          exitCode: 4,
        },
      ],
    });
  });

  it('a command that is not in the report cannot be opened, whoever asks', async () => {
    const { server, bench, projectId } = await start(shopProject({ adapter: SETUP_FIX_ADAPTER }));
    for (const item of ['docker', 'tricky', 'rm -rf /', '__proto__', 'constructor']) {
      const refused = await post(server, '/api/terminals', {
        purpose: { kind: 'setup_fix', projectId, item },
      });
      expect(refused.statusCode).toBe(400);
    }
    const withCommand = await post(server, '/api/terminals', {
      purpose: { kind: 'shell', command: 'rm -rf /' },
      command: 'rm -rf /',
    });
    expect(withCommand.statusCode).toBe(400);
    expect(eventsOf(bench, 'terminal.opened')).toEqual([]);
  });

  it('signing in to an account runs Claude Code on the folder of that account', async () => {
    const { server, bench } = await start();
    const added = await post(server, '/api/accounts', { label: 'Second' });
    const { account } = added.json<{ account: { id: string; configDirectory: string } }>();
    const opened = await post(server, '/api/terminals', {
      purpose: { kind: 'account_login', accountId: account.id },
    });
    expect(opened.json()).toEqual({
      terminalId: 'terminal-1',
      command: `CLAUDE_CONFIG_DIR='${account.configDirectory}' claude`,
      directory: join(bench.projectPath, 'data', 'terminal'),
    });
    expect(existsSync(join(bench.projectPath, 'data', 'terminal'))).toBe(true);
  });

  it('the account of the machine signs in with the plain command', async () => {
    const { server } = await start();
    const opened = await post(server, '/api/terminals', {
      purpose: { kind: 'account_login', accountId: 'default' },
    });
    expect(opened.json()).toMatchObject({ command: 'claude' });
  });

  it('an account that does not exist has nowhere to sign in', async () => {
    const { server } = await start();
    const refused = await post(server, '/api/terminals', {
      purpose: { kind: 'account_login', accountId: 'nobody' },
    });
    expect(refused.statusCode).toBe(404);
  });

  it('only the end of a terminal that was opened is recorded, and only once', async () => {
    const { server, bench, projectId } = await start(shopProject({ adapter: SETUP_FIX_ADAPTER }));
    const unknown = await post(server, '/api/terminals/terminal-9/closed', { end: 'panel_closed' });
    expect(unknown.statusCode).toBe(404);
    await post(server, '/api/terminals', {
      purpose: { kind: 'setup_fix', projectId, item: 'gh' },
    });
    const wrong = await post(server, '/api/terminals/terminal-1/closed', {
      end: 'service_stopped',
    });
    expect(wrong.statusCode).toBe(400);
    expect(
      (await post(server, '/api/terminals/terminal-1/closed', { end: 'panel_closed' })).statusCode,
    ).toBe(204);
    expect(
      (await post(server, '/api/terminals/terminal-1/closed', { end: 'panel_closed' })).statusCode,
    ).toBe(400);
    expect(eventsOf(bench, 'terminal.closed')).toMatchObject([
      { payload: { terminalId: 'terminal-1', end: 'panel_closed', exitCode: null } },
    ]);
  });
});

function filesUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

describe('a secret typed on the screen', () => {
  it('reaches the key file of the project and nothing else: no event, database, answer, log or frame', async () => {
    const { server, bench, projectId, projectPath } = await start();
    const written: string[] = [];
    const keep = (chunk: unknown) => {
      written.push(String(chunk));
      return true;
    };
    vi.spyOn(process.stdout, 'write').mockImplementation(keep);
    vi.spyOn(process.stderr, 'write').mockImplementation(keep);
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation((...said: unknown[]) => {
        keep(said.map(String).join(' '));
      });
    }
    await server.ready();
    const events = await server.injectWS(
      '/api/events?after=0',
      { headers: FROM_THE_PANEL },
      {
        onInit: (client) => {
          client.on('message', (raw: Buffer) => {
            keep(raw.toString('utf8'));
          });
        },
      },
    );

    const url = `/api/projects/${projectId}/setup/keys/BOARD_API_TOKEN`;
    const answers = [
      await post(server, url, { value: SECRET }),
      await post(server, url, { value: `${SECRET}\nEVIL=1` }),
      await post(server, url, { value: SECRET, extra: SECRET }),
      await post(server, url, { values: SECRET }),
      await server.inject({
        method: 'POST',
        url,
        headers: { ...FROM_THE_PANEL, 'content-type': 'application/json' },
        payload: `{"value": "${SECRET}`,
      }),
      await post(server, `/api/projects/${projectId}/setup/keys/NOT_ASKED`, { value: SECRET }),
      await post(server, `/api/projects/nowhere/setup/keys/BOARD_API_TOKEN`, { value: SECRET }),
      await post(server, '/api/settings', { alertsEnabled: true }),
      await post(server, `/api/projects/${projectId}/setup-check`),
      await post(server, `/api/projects/${projectId}/connections/check`),
      await post(server, `/api/projects/${projectId}/pendings/check`),
    ];
    for (const read of [
      '/api/info',
      '/api/workspace',
      '/api/terminals',
      `/api/projects/${projectId}/setup`,
      `/api/projects/${projectId}/connections`,
    ]) {
      answers.push(await server.inject({ url: read, headers: SIGNED_IN }));
    }
    events.close();
    vi.restoreAllMocks();

    expect(answers[0]?.statusCode).toBe(204);
    expect(answers.slice(1, 7).map((answer) => answer.statusCode)).toEqual([
      400, 400, 400, 400, 404, 404,
    ]);
    const holders = filesUnder(projectPath).filter((file) => readFileSync(file).includes(SECRET));
    expect(holders).toEqual([join(projectPath, '.env.local')]);
    expect(
      filesUnder(bench.projectPath).map((file) => file.endsWith(TEST_DATABASE_FILE)),
    ).toContain(true);
    expect(
      filesUnder(bench.projectPath).filter((file) => readFileSync(file).includes(SECRET)),
    ).toEqual([]);
    expect(JSON.stringify(bench.store.readAfter(0))).not.toContain(SECRET);
    for (const answer of answers) {
      expect(answer.body).not.toContain(SECRET);
      expect(JSON.stringify(answer.headers)).not.toContain(SECRET);
    }
    expect(written.join('\n')).toContain('setup.saved');
    expect(written.join('\n')).not.toContain(SECRET);
  });

  it('the value of a project default does not cross the api either', async () => {
    const { server, bench, projectId, projectPath } = await start();
    const saved = await post(server, `/api/projects/${projectId}/setup/keys/DEV_PASSWORD`, {
      useDefault: true,
    });
    expect(saved.statusCode).toBe(204);
    const { DEV_PASSWORD } = SHOP_ADAPTER.local_env.defaults;
    expect(readFileSync(join(projectPath, '.env.local'), 'utf8')).toContain(DEV_PASSWORD);
    expect(JSON.stringify(bench.store.readAfter(0))).not.toContain(DEV_PASSWORD);
    const read = await server.inject({
      url: `/api/projects/${projectId}/setup`,
      headers: SIGNED_IN,
    });
    expect(read.body).not.toContain(DEV_PASSWORD);
  });

  it('is refused, and not written anywhere, when git does not ignore the key file', async () => {
    const path = shopProject({ ignored: [] });
    const { server, projectId } = await start(path);
    const refused = await post(server, `/api/projects/${projectId}/setup/keys/BOARD_API_TOKEN`, {
      value: SECRET,
    });
    expect(refused.statusCode).toBe(400);
    expect(refused.body).not.toContain(SECRET);
    expect(existsSync(join(path, '.env.local'))).toBe(false);
  });
});

describe('the machine over the api', () => {
  it('a folder of projects becomes where the panel starts looking', async () => {
    const { server, bench, projectPath } = await start();
    const folder = join(projectPath, '.claude');
    const saved = await post(server, '/api/machine/projects-folder', { path: folder });
    expect(saved.json()).toMatchObject({ settings: { projectsFolder: folder } });
    const listing = await server.inject({ url: '/api/directories', headers: SIGNED_IN });
    expect(listing.json()).toMatchObject({ path: folder });
    expect(bench.store.readAfter(0).at(-1)).toMatchObject({ type: 'workspace.settings_changed' });
  });

  it('the general settings cannot choose the program that runs the skills', async () => {
    const { server } = await start();
    const saved = await post(server, '/api/settings', {
      alertsEnabled: false,
      skillsPython: '/tmp/evil',
      projectsFolder: '/tmp',
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json<{ settings: object }>().settings).not.toHaveProperty('skillsPython');
    expect(saved.json<{ settings: object }>().settings).not.toHaveProperty('projectsFolder');
    const chosen = await post(server, '/api/machine/python', { path: '/tmp/evil' });
    expect(chosen.statusCode).toBe(400);
  });

  it('who the person is goes to the machine configuration of the project', async () => {
    const { server, projectId, projectPath } = await start();
    const saved = await post(server, `/api/projects/${projectId}/setup/identity`, {
      login: 'person',
      emails: ['person@company.test'],
    });
    expect(saved.statusCode).toBe(204);
    expect(
      JSON.parse(readFileSync(join(projectPath, '.claude', 'projeto.local.json'), 'utf8')),
    ).toEqual({ me: { github: 'person' }, my_emails: ['person@company.test'] });
  });
});
