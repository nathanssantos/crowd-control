import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  SESSION_COOKIE,
  type TerminalServerMessage,
  terminalSocketPath,
} from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type DaemonConfig, DEFAULT_PORT } from './config.ts';
import { buildServer } from './http.ts';
import { createLoopReader, loopReaderOptions } from './loops.ts';
import { createPendingWatcher } from './pending-watcher.ts';
import { spawnNodePty } from './pty.ts';
import { createAccessPolicy } from './security.ts';
import { createSetupCheck, setupCheckOptions } from './setup-check.ts';
import { createSetupServices } from './setup-services.ts';
import { SHOP_ADAPTER, shopProject } from './setup-testing.ts';
import { createFleetServices } from './fleet/fleet-services.ts';
import { pythonRunner } from './skill-files.ts';
import { createTestBench, TEST_DATABASE_FILE, type TestBench } from './testing.ts';
import { createWorkReader, workReaderOptions } from './work.ts';

const TOKEN = 'a-token-that-is-long-enough-for-the-test-0123456789';
const HOST = `127.0.0.1:${String(DEFAULT_PORT)}`;
const ORIGIN = `http://${HOST}`;
const SIGNED_IN = { host: HOST, cookie: `${SESSION_COOKIE}=${TOKEN}` };
const FROM_THE_PANEL = { ...SIGNED_IN, origin: ORIGIN };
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
  const dataDirectory = bench.projectPath;
  const config: DaemonConfig = {
    port: DEFAULT_PORT,
    dataDirectory,
    webDistDirectory: join(dataDirectory, 'no-web-build'),
    developmentOrigins: [],
    engine: 'scripted',
    systemAlerts: false,
    watchesSources: false,
    browseRoot: dataDirectory,
    personalSkillsDirectory: join(dataDirectory, 'no-personal-skills'),
    claudeConfigDirectory: join(dataDirectory, 'claude-home'),
    python: 'python3',
  };
  const now = () => new Date();
  const manager = bench.newManager();
  const loops = createLoopReader(loopReaderOptions(config));
  const work = createWorkReader(workReaderOptions(config, now));
  const setup = createSetupCheck(setupCheckOptions(config, now));
  const bin = join(dataDirectory, 'bin');
  mkdirSync(bin);
  writeFileSync(
    join(bin, 'gh'),
    '#!/bin/sh\necho "fake sign in, $*"; read answer; echo "answered ${#answer}"; exit 4\n',
    { mode: 0o755 },
  );
  let nextId = 0;
  running = await buildServer({
    config,
    access: createAccessPolicy(TOKEN, DEFAULT_PORT, []),
    store: bench.store,
    manager,
    attachments: bench.attachments,
    live: bench.live,
    loops,
    work,
    pendings: createPendingWatcher({ manager, work, loops, now }),
    setup,
    fleet: createFleetServices({ config, manager, runtime: bench.fake.runtime, now }),
    setupServices: createSetupServices({
      config,
      manager,
      store: bench.store,
      setup,
      accountFolders: bench.accountFolders,
      runPython: pythonRunner('python3'),
      spawnPty: spawnNodePty,
      parentEnvironment: {
        PATH: `${bin}:/usr/bin:/bin`,
        CROWD_CONTROL_TERMINAL_SHELL: '/bin/sh',
      },
      newId: () => `terminal-${String(++nextId)}`,
      now,
      runProgram: () => Promise.resolve(null),
    }),
  });
  const { id } = manager.registerProject(projectPath, 'Shop');
  return { server: running, bench, projectId: id, projectPath };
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

type PanelSocket = Awaited<ReturnType<FastifyInstance['injectWS']>>;

async function attached(
  server: FastifyInstance,
  terminalId: string,
): Promise<{ socket: PanelSocket; said: () => string; end: Promise<TerminalServerMessage[]> }> {
  await server.ready();
  const messages: TerminalServerMessage[] = [];
  let finish: (messages: TerminalServerMessage[]) => void = () => undefined;
  const end = new Promise<TerminalServerMessage[]>((resolve) => {
    finish = resolve;
  });
  const socket = await server.injectWS(
    `${terminalSocketPath(terminalId)}?columns=80&rows=24`,
    { headers: FROM_THE_PANEL },
    {
      onInit: (client) => {
        client.on('message', (raw: Buffer) => {
          messages.push(JSON.parse(raw.toString('utf8')) as TerminalServerMessage);
        });
        client.on('close', () => {
          finish(messages);
        });
      },
    },
  );
  const said = () =>
    messages.map((message) => (message.type === 'output' ? message.data : '')).join('');
  return { socket, said, end };
}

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
  ] as const)('%s %s asks for the cookie and refuses another host', async (method, url) => {
    const { server } = await start();
    const withoutCookie = await server.inject({ method, url, headers: { host: HOST } });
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
    ['without the cookie', { host: HOST, origin: ORIGIN }],
    ['from another site', { ...SIGNED_IN, origin: 'https://evil.example' }],
    ['without an origin', SIGNED_IN],
    ['addressed to another host', { ...FROM_THE_PANEL, host: 'evil.example' }],
  ])('a terminal is not reached %s', async (_who, headers) => {
    const { server, bench, projectId } = await start(shopProject({ adapter: SETUP_FIX_ADAPTER }));
    const opened = await post(server, '/api/terminals', {
      purpose: { kind: 'setup_fix', projectId, item: 'gh' },
    });
    const { terminalId } = opened.json<{ terminalId: string }>();
    await server.ready();
    await expect(
      server.injectWS(`${terminalSocketPath(terminalId)}?columns=80&rows=24`, { headers }),
    ).rejects.toThrow();
    expect(eventsOf(bench, 'terminal.opened')).toEqual([]);
  });
});

describe('the terminal over the api', () => {
  it('runs the command the skill proposed, talks both ways and is audited without what was typed', async () => {
    const { server, bench, projectId, projectPath } = await start(
      shopProject({ adapter: SETUP_FIX_ADAPTER }),
    );
    const opened = await post(server, '/api/terminals', {
      purpose: { kind: 'setup_fix', projectId, item: 'gh' },
    });
    expect(opened.json()).toEqual({
      terminalId: 'terminal-1',
      command: 'gh auth login',
      directory: projectPath,
    });
    const { socket, said, end } = await attached(server, 'terminal-1');
    await vi.waitFor(() => {
      expect(said()).toContain('fake sign in, auth login');
    });
    socket.send(JSON.stringify({ type: 'input', data: `${SECRET}\r` }));
    const messages = await end;
    expect(said()).toContain(`answered ${String(SECRET.length)}`);
    expect(messages.at(-1)).toEqual({ type: 'exit', exitCode: 4 });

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
    expect(JSON.stringify(bench.store.readAfter(0))).not.toContain(SECRET);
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
    writeFileSync(
      join(bench.projectPath, 'bin', 'claude'),
      '#!/bin/sh\necho "folder=$CLAUDE_CONFIG_DIR"\n',
      { mode: 0o755 },
    );
    const opened = await post(server, '/api/terminals', {
      purpose: { kind: 'account_login', accountId: account.id },
    });
    expect(opened.json()).toMatchObject({
      command: `CLAUDE_CONFIG_DIR='${account.configDirectory}' claude`,
    });
    const { said, end } = await attached(server, 'terminal-1');
    await end;
    expect(said()).toContain(`folder=${account.configDirectory}`);
  });

  it('an account that does not exist has nowhere to sign in', async () => {
    const { server } = await start();
    const refused = await post(server, '/api/terminals', {
      purpose: { kind: 'account_login', accountId: 'nobody' },
    });
    expect(refused.statusCode).toBe(404);
  });

  it('closing the screen ends the command', async () => {
    const { server, bench, projectId } = await start(shopProject({ adapter: SETUP_FIX_ADAPTER }));
    await post(server, '/api/terminals', {
      purpose: { kind: 'setup_fix', projectId, item: 'gh' },
    });
    const { socket, said } = await attached(server, 'terminal-1');
    await vi.waitFor(() => {
      expect(said()).toContain('fake sign in');
    });
    socket.terminate();
    await vi.waitFor(() => {
      expect(eventsOf(bench, 'terminal.closed')).toMatchObject([
        { payload: { terminalId: 'terminal-1', end: 'panel_closed' } },
      ]);
    });
  });

  it('a terminal nobody opened closes at once', async () => {
    const { server, bench } = await start();
    const { end } = await attached(server, 'terminal-99');
    expect(await end).toEqual([]);
    expect(eventsOf(bench, 'terminal.opened')).toEqual([]);
  });

  it('a message that is not of the protocol is ignored', async () => {
    const { server, projectId } = await start(shopProject({ adapter: SETUP_FIX_ADAPTER }));
    await post(server, '/api/terminals', {
      purpose: { kind: 'setup_fix', projectId, item: 'gh' },
    });
    const { socket, said, end } = await attached(server, 'terminal-1');
    await vi.waitFor(() => {
      expect(said()).toContain('fake sign in');
    });
    socket.send('not json');
    socket.send(JSON.stringify({ type: 'input' }));
    socket.send(JSON.stringify({ type: 'resize', size: { columns: 0, rows: 9000 } }));
    socket.send(JSON.stringify({ type: 'input', data: 'ok\r' }));
    await end;
    expect(said()).toContain('answered 2');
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
      '/api/events?after=0&live=1',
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
      await post(server, `/api/projects/${projectId}/work/refresh`),
    ];
    for (const read of [
      '/api/info',
      '/api/workspace',
      '/api/terminals',
      `/api/projects/${projectId}/setup`,
      `/api/projects/${projectId}/connections`,
      `/api/projects/${projectId}/work`,
      `/api/projects/${projectId}/skills`,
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
