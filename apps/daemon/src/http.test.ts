import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SESSION_COOKIE } from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { webBuildIdOf } from './http.ts';
import {
  FROM_THE_PANEL,
  SIGNED_IN,
  startTestServer,
  TEST_HOST,
  TEST_ORIGIN,
  TEST_TOKEN,
  type TestServerOptions,
} from './server-testing.ts';
import { createTestBench, type TestBench } from './testing.ts';

const DEV_ORIGIN = 'http://127.0.0.1:5180';

let server: FastifyInstance | undefined;

async function startServer(
  options: TestServerOptions = {},
): Promise<{ server: FastifyInstance; bench: TestBench }> {
  const bench = createTestBench();
  const started = await startTestServer(bench, {
    setup: false,
    ...options,
    config: { developmentOrigins: [DEV_ORIGIN], ...options.config },
  });
  server = started.server;
  return { server, bench };
}

function post(target: FastifyInstance, url: string, payload?: unknown) {
  return target.inject({
    method: 'POST',
    url,
    headers: FROM_THE_PANEL,
    ...(payload === undefined ? {} : { payload: payload as object }),
  });
}

async function registerProject(target: FastifyInstance, bench: TestBench): Promise<string> {
  const response = await post(target, '/api/projects', { path: bench.projectPath, name: 'Shop' });
  return response.json<{ project: { id: string } }>().project.id;
}

afterEach(async () => {
  await server?.close();
  server = undefined;
});

describe('who may talk to the service', () => {
  it('a request addressed to another host name is refused', async () => {
    const { server } = await startServer();
    const response = await server.inject({
      url: '/api/workspace',
      headers: { ...SIGNED_IN, host: 'evil.example:4317' },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ error: 'unknown_host' });
  });

  it('the api without the installation cookie answers not signed in', async () => {
    const { server } = await startServer();
    const response = await server.inject({ url: '/api/workspace', headers: { host: TEST_HOST } });
    expect(response.statusCode).toBe(401);
  });

  it('a wrong cookie is not accepted', async () => {
    const { server } = await startServer();
    const response = await server.inject({
      url: '/api/workspace',
      headers: { host: TEST_HOST, cookie: `${SESSION_COOKIE}=not-the-token` },
    });
    expect(response.statusCode).toBe(401);
  });

  it('a command sent from another site is refused even with the cookie', async () => {
    const { server, bench } = await startServer();
    const response = await server.inject({
      method: 'POST',
      url: '/api/projects',
      headers: { ...SIGNED_IN, origin: 'https://evil.example' },
      payload: { path: bench.projectPath },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ error: 'untrusted_origin' });
  });

  it('a command without origin is refused', async () => {
    const { server, bench } = await startServer();
    const response = await server.inject({
      method: 'POST',
      url: '/api/projects',
      headers: SIGNED_IN,
      payload: { path: bench.projectPath },
    });
    expect(response.statusCode).toBe(403);
  });

  it('the screens in development are a trusted origin', async () => {
    const { server, bench } = await startServer();
    const response = await server.inject({
      method: 'POST',
      url: '/api/projects',
      headers: { ...SIGNED_IN, origin: DEV_ORIGIN },
      payload: { path: bench.projectPath },
    });
    expect(response.statusCode).toBe(200);
  });

  it('the entry link with the right token sets a cookie scripts cannot read', async () => {
    const { server } = await startServer();
    const response = await server.inject({
      url: `/auth?token=${TEST_TOKEN}`,
      headers: { host: TEST_HOST },
    });
    expect(response.statusCode).toBe(302);
    const cookie = String(response.headers['set-cookie']);
    expect(cookie).toContain(`${SESSION_COOKIE}=${TEST_TOKEN}`);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
  });

  it('the entry link with a wrong token sets nothing', async () => {
    const { server } = await startServer();
    const response = await server.inject({ url: '/auth?token=nope', headers: { host: TEST_HOST } });
    expect(response.statusCode).toBe(401);
    expect(response.headers['set-cookie']).toBeUndefined();
  });
});

describe('the token in a header, for a screen inside the editor', () => {
  it('opens the api like the cookie does', async () => {
    const { server } = await startServer();
    const response = await server.inject({
      url: '/api/workspace',
      headers: { host: TEST_HOST, authorization: `Bearer ${TEST_TOKEN}` },
    });
    expect(response.statusCode).toBe(200);
  });

  it('a wrong token, or one without its scheme, is not accepted', async () => {
    const { server } = await startServer();
    for (const authorization of ['Bearer not-the-token', TEST_TOKEN, `Basic ${TEST_TOKEN}`]) {
      const response = await server.inject({
        url: '/api/workspace',
        headers: { host: TEST_HOST, authorization },
      });
      expect(response.statusCode).toBe(401);
    }
  });

  it('the right token from another site is still refused for a command', async () => {
    const { server, bench } = await startServer();
    const response = await server.inject({
      method: 'POST',
      url: '/api/projects',
      headers: {
        host: TEST_HOST,
        authorization: `Bearer ${TEST_TOKEN}`,
        origin: 'https://evil.example',
      },
      payload: { path: bench.projectPath },
    });
    expect(response.statusCode).toBe(403);
  });
});

describe('a ticket for the events of a screen inside the editor', () => {
  async function ticketOf(target: FastifyInstance): Promise<string> {
    const response = await target.inject({
      method: 'POST',
      url: '/api/events/ticket',
      headers: { host: TEST_HOST, authorization: `Bearer ${TEST_TOKEN}`, origin: TEST_ORIGIN },
    });
    return response.json<{ ticket: string }>().ticket;
  }

  function openEvents(target: FastifyInstance, ticket: string) {
    return target.injectWS(`/api/events?after=0&ticket=${ticket}`, {
      headers: { host: TEST_HOST, origin: TEST_ORIGIN },
    });
  }

  it('opens the events once; the same ticket again is refused', async () => {
    const { server } = await startServer();
    await server.ready();
    const ticket = await ticketOf(server);
    const socket = await openEvents(server, ticket);
    socket.terminate();
    await expect(openEvents(server, ticket)).rejects.toThrow(/401/);
  });

  it('a ticket older than 30 seconds is refused', async () => {
    let time = Date.parse('2026-11-25T12:00:00.000Z');
    const { server } = await startServer({ now: () => new Date(time) });
    await server.ready();
    const ticket = await ticketOf(server);
    time += 1000 * 30;
    await expect(openEvents(server, ticket)).rejects.toThrow(/401/);
  });

  it('is handed out only to who is signed in, and opens nothing but the events', async () => {
    const { server } = await startServer();
    const stranger = await server.inject({
      method: 'POST',
      url: '/api/events/ticket',
      headers: { host: TEST_HOST, origin: TEST_ORIGIN },
    });
    expect(stranger.statusCode).toBe(401);
    const ticket = await ticketOf(server);
    const elsewhere = await server.inject({
      url: `/api/workspace?ticket=${ticket}`,
      headers: { host: TEST_HOST },
    });
    expect(elsewhere.statusCode).toBe(401);
  });
});

describe('where the screens may be framed', () => {
  it('only inside the editor webview and the service itself', async () => {
    const web = mkdtempSync(join(tmpdir(), 'panel-web-'));
    writeFileSync(join(web, 'index.html'), '<title>first</title>');
    const { server } = await startServer({ config: { webDistDirectory: web } });
    for (const url of ['/', '/api/info']) {
      const response = await server.inject({ url, headers: SIGNED_IN });
      expect(response.headers['content-security-policy']).toBe(
        "frame-ancestors 'self' vscode-webview: vscode-file://vscode-app",
      );
      expect(response.headers['x-frame-options']).toBeUndefined();
    }
  });
});

describe('the workspace', () => {
  it('comes whole, in the shape every screen reads', async () => {
    const { server, bench } = await startServer();
    const projectId = await registerProject(server, bench);
    const response = await server.inject({ url: '/api/workspace', headers: SIGNED_IN });
    const workspace = response.json<Record<string, unknown>>();
    expect(Object.keys(workspace)).toEqual([
      'lastEventId',
      'settings',
      'projects',
      'accounts',
      'accountOrder',
      'pendings',
      'dismissed',
      'limits',
      'terminals',
      'assistant',
    ]);
    expect(workspace.projects).toMatchObject({ [projectId]: { name: 'Shop' } });
  });

  it('the info says the version of the contract and the last event', async () => {
    const { server, bench } = await startServer();
    await registerProject(server, bench);
    const info = await server.inject({ url: '/api/info', headers: SIGNED_IN });
    expect(info.json()).toEqual({ protocolVersion: 2, lastEventId: 1, webBuildId: null });
  });

  it('a project leaves the workspace when removed, and an unknown one is not found', async () => {
    const { server, bench } = await startServer();
    const projectId = await registerProject(server, bench);
    const removed = await server.inject({
      method: 'DELETE',
      url: `/api/projects/${projectId}`,
      headers: FROM_THE_PANEL,
    });
    expect(removed.statusCode).toBe(204);
    const again = await server.inject({
      method: 'DELETE',
      url: `/api/projects/${projectId}`,
      headers: FROM_THE_PANEL,
    });
    expect(again.statusCode).toBe(404);
  });

  it('the events come over the socket, from the one after the id asked', async () => {
    const { server, bench } = await startServer();
    await registerProject(server, bench);
    await server.ready();
    const received: unknown[] = [];
    const socket = await server.injectWS(
      '/api/events?after=0',
      { headers: FROM_THE_PANEL },
      {
        onInit: (client) => {
          client.on('message', (raw: Buffer) => received.push(JSON.parse(raw.toString('utf8'))));
        },
      },
    );
    await post(server, '/api/settings', { alertsEnabled: false });
    await vi.waitFor(() => {
      expect(received).toMatchObject([
        { id: 1, type: 'project.registered' },
        { id: 2, type: 'workspace.settings_changed' },
      ]);
    });
    socket.terminate();
  });
});

describe('commands', () => {
  it('a body that does not match the contract is refused', async () => {
    const { server } = await startServer();
    const response = await post(server, '/api/projects', { name: 'no path' });
    expect(response.statusCode).toBe(400);
  });

  it('a command without body is accepted even when it declares json', async () => {
    const { server, bench } = await startServer();
    const response = await server.inject({
      method: 'POST',
      url: '/api/alerts/test',
      headers: { ...FROM_THE_PANEL, 'content-type': 'application/json' },
    });
    expect(response.statusCode).toBe(204);
    expect(bench.alerts).toHaveLength(1);
  });

  it('a body that is not json is refused as a bad request', async () => {
    const { server } = await startServer();
    const response = await server.inject({
      method: 'POST',
      url: '/api/projects',
      headers: { ...FROM_THE_PANEL, 'content-type': 'application/json' },
      payload: '{not json',
    });
    expect(response.statusCode).toBe(400);
  });

  it('the settings are changed one field at a time and returned whole, with the event that carries them', async () => {
    const { server } = await startServer();
    await post(server, '/api/settings', { sourceWatchMinutes: 5 });
    const response = await post(server, '/api/settings', { alertsEnabled: false });
    expect(response.json()).toEqual({
      settings: { alertsEnabled: false, sourceWatchMinutes: 5 },
      lastEventId: 2,
    });
  });

  it('a setting that is not one of the service is ignored', async () => {
    const { server } = await startServer();
    const response = await post(server, '/api/settings', { defaultPermissionMode: 'auto' });
    expect(response.json()).toEqual({ settings: { alertsEnabled: true }, lastEventId: 1 });
  });

  it('the folder listing marks the folders that already have claude code configuration', async () => {
    const { server, bench } = await startServer();
    mkdirSync(join(bench.projectPath, 'shop', '.claude'), { recursive: true });
    const response = await server.inject({
      url: `/api/directories?path=${encodeURIComponent(bench.projectPath)}`,
      headers: SIGNED_IN,
    });
    const listing = response.json<{ path: string; entries: { name: string }[] }>();
    expect(listing.path).toBe(bench.projectPath);
    expect(listing.entries).toContainEqual({
      name: 'shop',
      path: join(bench.projectPath, 'shop'),
      hasClaudeConfig: true,
    });
  });

  it('a path that is not a folder is refused', async () => {
    const { server, bench } = await startServer();
    const response = await server.inject({
      url: `/api/directories?path=${encodeURIComponent(join(bench.projectPath, 'missing'))}`,
      headers: SIGNED_IN,
    });
    expect(response.statusCode).toBe(400);
  });
});

describe('the loops of a project', () => {
  it('a project without the loop skill answers that loops are not available', async () => {
    const { server, bench } = await startServer();
    const projectId = await registerProject(server, bench);
    const listing = await server.inject({
      url: `/api/projects/${projectId}/loops`,
      headers: SIGNED_IN,
    });
    expect(listing.json()).toEqual({ available: false, loops: [], unreadable: [] });
    const missing = await server.inject({
      url: `/api/projects/${projectId}/loops/epic-9`,
      headers: SIGNED_IN,
    });
    expect(missing.statusCode).toBe(404);
  });

  it('the loops of an unknown project are not found', async () => {
    const { server } = await startServer();
    const response = await server.inject({ url: '/api/projects/nope/loops', headers: SIGNED_IN });
    expect(response.statusCode).toBe(404);
  });

  it('a loop that does not exist and a state the loop does not have are refused', async () => {
    const { server, bench } = await startServer();
    const projectId = await registerProject(server, bench);
    const wrongState = await post(server, `/api/projects/${projectId}/loops/epic-9/items/3`, {
      state: 'in progress',
    });
    expect(wrongState.statusCode).toBe(400);
    const noLoop = await post(server, `/api/projects/${projectId}/loops/epic-9/status`, {
      status: 'done',
    });
    expect(noLoop.statusCode).toBe(404);
  });
});

describe('the checks of a project', () => {
  it('a project without the setup skill answers that there is no check', async () => {
    const { server, bench } = await startServer();
    const projectId = await registerProject(server, bench);
    const response = await post(server, `/api/projects/${projectId}/setup-check`);
    expect(response.json()).toEqual({ available: false, report: null });
  });

  it('a project without the skills has no pending item to find', async () => {
    const { server, bench } = await startServer();
    const projectId = await registerProject(server, bench);
    const response = await post(server, `/api/projects/${projectId}/pendings/check`);
    expect(response.json()).toEqual({ pendings: [] });
    const unknown = await post(server, '/api/projects/nope/pendings/check');
    expect(unknown.statusCode).toBe(404);
  });
});

describe('which build of the screens the service is serving', () => {
  it('has no build id while there is no build', async () => {
    const { server } = await startServer();
    const info = await server.inject({ method: 'GET', url: '/api/info', headers: SIGNED_IN });
    expect(info.json<{ webBuildId: string | null }>().webBuildId).toBeNull();
  });

  it('the build id follows the entry page: same page same id, another page another id', () => {
    const directory = mkdtempSync(join(tmpdir(), 'crowd-control-web-'));
    writeFileSync(join(directory, 'index.html'), '<script src="/assets/index-a.js"></script>');
    const first = webBuildIdOf(directory);
    expect(first).toHaveLength(16);
    expect(webBuildIdOf(directory)).toBe(first);
    writeFileSync(join(directory, 'index.html'), '<script src="/assets/index-b.js"></script>');
    expect(webBuildIdOf(directory)).not.toBe(first);
  });
});

describe('the accounts, over the api', () => {
  it('an account is added, renamed, put first, checked and removed', async () => {
    const { server } = await startServer();
    const added = await post(server, '/api/accounts', { label: 'Personal' });
    const { account, loginCommand } = added.json<{
      account: { id: string; configDirectory: string };
      loginCommand: string;
    }>();
    expect(loginCommand).toBe(`CLAUDE_CONFIG_DIR='${account.configDirectory}' claude`);

    const renamed = await post(server, `/api/accounts/${account.id}`, { label: 'Mine' });
    expect(renamed.json()).toMatchObject({ account: { label: 'Mine', enabled: true } });

    const ordered = await post(server, '/api/accounts/order', {
      accountIds: [account.id, 'default'],
    });
    expect(ordered.json()).toEqual({ accountIds: [account.id, 'default'] });

    const checked = await post(server, `/api/accounts/${account.id}/check`);
    expect(checked.json()).toMatchObject({ account: { identity: null }, loginCommand });

    const removed = await server.inject({
      method: 'DELETE',
      url: `/api/accounts/${account.id}`,
      headers: FROM_THE_PANEL,
    });
    expect(removed.statusCode).toBe(204);
    const workspace = await server.inject({ url: '/api/workspace', headers: SIGNED_IN });
    expect(workspace.json<{ accountOrder: string[] }>().accountOrder).toEqual(['default']);
  });

  it('an account without a name, an unknown account and the account of the machine are refused', async () => {
    const { server } = await startServer();
    expect((await post(server, '/api/accounts', { label: '  ' })).statusCode).toBe(400);
    expect((await post(server, '/api/accounts/nope/check')).statusCode).toBe(404);
    const machine = await server.inject({
      method: 'DELETE',
      url: '/api/accounts/default',
      headers: FROM_THE_PANEL,
    });
    expect(machine.statusCode).toBe(400);
  });
});

describe('what the person marks as handled', () => {
  it('is refused when nothing with that key waits, and when nothing with it was marked', async () => {
    const { server } = await startServer();
    expect((await post(server, '/api/waiting/dismiss', { key: 'p1:nothing' })).statusCode).toBe(
      404,
    );
    expect((await post(server, '/api/waiting/restore', { key: 'p1:nothing' })).statusCode).toBe(
      404,
    );
    expect((await post(server, '/api/waiting/dismiss', { key: '' })).statusCode).toBe(400);
  });

  it('an account nobody signed in to leaves the list when marked, and comes back when restored', async () => {
    const { server } = await startServer();
    const added = await post(server, '/api/accounts', { label: 'Personal' });
    const key = `account_signed_out:${added.json<{ account: { id: string } }>().account.id}`;
    expect((await post(server, '/api/waiting/dismiss', { key })).statusCode).toBe(204);
    const workspace = await server.inject({ url: '/api/workspace', headers: SIGNED_IN });
    expect(workspace.json<{ dismissed: Record<string, string> }>().dismissed).toEqual({
      [key]: 'Personal',
    });
    expect((await post(server, '/api/waiting/restore', { key })).statusCode).toBe(204);
  });
});

describe('what left the service', () => {
  it.each([
    ['POST', '/api/requests'],
    ['GET', '/api/sessions/s1/events'],
    ['POST', '/api/attention/a1/resolve'],
    ['GET', '/api/projects/p1/work'],
    ['GET', '/api/plan'],
    ['POST', '/api/triage'],
    ['GET', '/api/projects/p1/worktrees'],
    ['GET', '/api/projects/p1/skills'],
    ['GET', '/api/projects/p1/permission-policy'],
  ] as const)('%s %s answers not found', async (method, url) => {
    const { server } = await startServer();
    const response = await server.inject({ method, url, headers: FROM_THE_PANEL });
    expect(response.statusCode).toBe(404);
  });
});

describe('the files of the screens', () => {
  async function serverWithWeb(): Promise<{ server: FastifyInstance; web: string }> {
    const web = mkdtempSync(join(tmpdir(), 'panel-web-'));
    writeFileSync(join(web, 'index.html'), '<title>first</title>');
    const started = await startServer({ config: { webDistDirectory: web } });
    return { server: started.server, web };
  }

  it('a new build placed on disk is served without restarting the service', async () => {
    const { server, web } = await serverWithWeb();
    mkdirSync(join(web, 'assets'), { recursive: true });
    writeFileSync(join(web, 'assets', 'index-new.js'), 'export {}');
    writeFileSync(join(web, 'index.html'), '<title>second</title>');
    const page = await server.inject({ url: '/', headers: SIGNED_IN });
    expect(page.body).toContain('second');
    const script = await server.inject({ url: '/assets/index-new.js', headers: SIGNED_IN });
    expect(script.headers['content-type']).toMatch(/javascript/);
  });

  it('a file that is not there is not found, never the page in its place', async () => {
    const { server } = await serverWithWeb();
    const missing = await server.inject({ url: '/assets/index-old.js', headers: SIGNED_IN });
    expect(missing.statusCode).toBe(404);
  });

  it('a screen opened by its address is the page', async () => {
    const { server } = await serverWithWeb();
    const screen = await server.inject({ url: '/loops/abc', headers: SIGNED_IN });
    expect(screen.statusCode).toBe(200);
    expect(screen.body).toContain('first');
  });
});
