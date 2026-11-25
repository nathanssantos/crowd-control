import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HAND_OVER_TOOL, SESSION_COOKIE } from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { type DaemonConfig, DEFAULT_PORT } from './config.ts';
import { buildServer, webBuildIdOf } from './http.ts';
import { createFleetServices } from './fleet/fleet-services.ts';
import { createLoopReader, loopReaderOptions } from './loops.ts';
import { createPendingWatcher } from './pending-watcher.ts';
import { createAccessPolicy } from './security.ts';
import { createSetupCheck, setupCheckOptions } from './setup-check.ts';
import { createTestBench, type TestBench, TINY_PNG_BASE64 } from './testing.ts';
import { createWorkReader, workReaderOptions } from './work.ts';

const TOKEN = 'a-token-that-is-long-enough-for-the-test-0123456789';
const HOST = `127.0.0.1:${String(DEFAULT_PORT)}`;
const ORIGIN = `http://${HOST}`;
const DEV_ORIGIN = 'http://127.0.0.1:5180';
const SIGNED_IN = { host: HOST, cookie: `${SESSION_COOKIE}=${TOKEN}` };

let server: FastifyInstance | undefined;

async function startServer(): Promise<{ server: FastifyInstance; bench: TestBench }> {
  const bench = createTestBench();
  const config: DaemonConfig = {
    port: DEFAULT_PORT,
    dataDirectory: bench.projectPath,
    webDistDirectory: `${bench.projectPath}/no-web-build`,
    developmentOrigins: [DEV_ORIGIN],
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
    access: createAccessPolicy(TOKEN, DEFAULT_PORT, [DEV_ORIGIN]),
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
  return { server, bench };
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
    const response = await server.inject({ url: '/api/workspace', headers: { host: HOST } });
    expect(response.statusCode).toBe(401);
  });

  it('a wrong cookie is not accepted', async () => {
    const { server } = await startServer();
    const response = await server.inject({
      url: '/api/workspace',
      headers: { host: HOST, cookie: `${SESSION_COOKIE}=${TOKEN}x` },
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

  it('the panel in development is a trusted origin', async () => {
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
    const response = await server.inject({ url: `/auth?token=${TOKEN}`, headers: { host: HOST } });
    expect(response.statusCode).toBe(302);
    const cookie = String(response.headers['set-cookie']);
    expect(cookie).toContain(`${SESSION_COOKIE}=${TOKEN}`);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
  });

  it('the entry link with a wrong token sets nothing', async () => {
    const { server } = await startServer();
    const response = await server.inject({ url: '/auth?token=nope', headers: { host: HOST } });
    expect(response.statusCode).toBe(401);
    expect(response.headers['set-cookie']).toBeUndefined();
  });
});

describe('commands', () => {
  async function registerProject(server: FastifyInstance, bench: TestBench): Promise<string> {
    const response = await server.inject({
      method: 'POST',
      url: '/api/projects',
      headers: { ...SIGNED_IN, origin: ORIGIN },
      payload: { path: bench.projectPath, name: 'Shop' },
    });
    return response.json<{ project: { id: string } }>().project.id;
  }

  it('a request with a pasted image reaches the project agent and can be read back', async () => {
    const { server, bench } = await startServer();
    const projectId = await registerProject(server, bench);
    const created = await server.inject({
      method: 'POST',
      url: '/api/requests',
      headers: { ...SIGNED_IN, origin: ORIGIN },
      payload: {
        projectId,
        text: 'Finish this:',
        attachments: [{ name: 'print.png', mediaType: 'image/png', dataBase64: TINY_PNG_BASE64 }],
      },
    });
    expect(created.statusCode).toBe(200);
    const { sessionId } = created.json<{ sessionId: string }>();
    expect(bench.fake.latest().sent[0]?.images).toHaveLength(1);

    const events = await server.inject({
      url: `/api/sessions/${sessionId}/events`,
      headers: SIGNED_IN,
    });
    const message = events
      .json<{ events: { type: string; payload: { attachments?: { id: string }[] } }[] }>()
      .events.find((event) => event.type === 'message.user');
    const attachmentId = message?.payload.attachments?.[0]?.id ?? '';
    const image = await server.inject({
      url: `/api/attachments/${attachmentId}`,
      headers: SIGNED_IN,
    });
    expect(image.headers['content-type']).toBe('image/png');
    expect(image.rawPayload.toString('base64')).toBe(TINY_PNG_BASE64);
  });

  function writtenReport(): string {
    const path = join(mkdtempSync(join(tmpdir(), 'delivered-')), 'report.html');
    writeFileSync(path, '<h1>Report</h1>');
    return path;
  }

  async function handOver(
    server: FastifyInstance,
    bench: TestBench,
    path: string,
  ): Promise<string> {
    const projectId = await registerProject(server, bench);
    const created = await server.inject({
      method: 'POST',
      url: '/api/requests',
      headers: { ...SIGNED_IN, origin: ORIGIN },
      payload: { projectId, text: 'Write the report', attachments: [] },
    });
    const { sessionId } = created.json<{ sessionId: string }>();
    const { handlers } = bench.fake.latest().options;
    handlers.onEvent({
      type: 'tool.started',
      payload: {
        sessionId,
        toolUseId: 'hand-1',
        agentToolUseId: null,
        name: HAND_OVER_TOOL,
        input: { title: 'Report', path },
      },
    });
    handlers.onEvent({
      type: 'tool.finished',
      payload: {
        sessionId,
        toolUseId: 'hand-1',
        isError: false,
        output: 'Handed over: Report',
        truncated: false,
        structured: null,
      },
    });
    return 'hand-1';
  }

  it('a file the agent handed over opens from the panel, and a page it wrote cannot run scripts', async () => {
    const { server, bench } = await startServer();
    const toolUseId = await handOver(server, bench, writtenReport());

    const file = await server.inject({ url: `/api/deliverables/${toolUseId}`, headers: SIGNED_IN });
    expect(file.statusCode).toBe(200);
    expect(file.body).toBe('<h1>Report</h1>');
    expect(file.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(String(file.headers['content-security-policy'])).toMatch(/^sandbox;/);
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    expect(String(file.headers['content-disposition'])).toMatch(/^inline;/);
  });

  it('a delivered file asks for the installation cookie like everything else', async () => {
    const { server, bench } = await startServer();
    const toolUseId = await handOver(server, bench, writtenReport());
    const file = await server.inject({
      url: `/api/deliverables/${toolUseId}`,
      headers: { host: HOST },
    });
    expect(file.statusCode).toBe(401);
  });

  it('only what an agent handed over is served: any other id finds nothing', async () => {
    const { server, bench } = await startServer();
    writeFileSync(join(bench.projectPath, 'secret.txt'), 'x');
    await registerProject(server, bench);
    const guess = await server.inject({ url: '/api/deliverables/secret.txt', headers: SIGNED_IN });
    expect(guess.statusCode).toBe(404);
  });

  it('nothing inside the data folder of the panel is served, even when an agent hands it over', async () => {
    const { server, bench } = await startServer();
    writeFileSync(join(bench.projectPath, 'token'), 'secret');
    const toolUseId = await handOver(server, bench, 'token');
    const file = await server.inject({ url: `/api/deliverables/${toolUseId}`, headers: SIGNED_IN });
    expect(file.statusCode).toBe(404);
  });

  it('a delivered file that was removed afterwards answers not found', async () => {
    const { server, bench } = await startServer();
    const toolUseId = await handOver(server, bench, 'out/never-written.pdf');
    const file = await server.inject({ url: `/api/deliverables/${toolUseId}`, headers: SIGNED_IN });
    expect(file.statusCode).toBe(404);
  });

  it('an attachment that is not an image is refused', async () => {
    const { server, bench } = await startServer();
    const projectId = await registerProject(server, bench);
    const response = await server.inject({
      method: 'POST',
      url: '/api/requests',
      headers: { ...SIGNED_IN, origin: ORIGIN },
      payload: {
        projectId,
        text: 'Run this',
        attachments: [
          { name: 'tool.sh', mediaType: 'text/x-shellscript', dataBase64: 'ZWNobyBoaQ==' },
        ],
      },
    });
    expect(response.statusCode).toBe(400);
    expect(bench.fake.started).toHaveLength(0);
  });

  it('a body that does not match the contract is refused', async () => {
    const { server } = await startServer();
    const response = await server.inject({
      method: 'POST',
      url: '/api/requests',
      headers: { ...SIGNED_IN, origin: ORIGIN },
      payload: { text: 'no project' },
    });
    expect(response.statusCode).toBe(400);
  });

  it('a command without body is accepted even when it declares json', async () => {
    const { server, bench } = await startServer();
    const projectId = await registerProject(server, bench);
    const created = await server.inject({
      method: 'POST',
      url: '/api/requests',
      headers: { ...SIGNED_IN, origin: ORIGIN },
      payload: { projectId, text: 'Finish this' },
    });
    const { sessionId } = created.json<{ sessionId: string }>();
    const response = await server.inject({
      method: 'POST',
      url: `/api/sessions/${sessionId}/interrupt`,
      headers: { ...SIGNED_IN, origin: ORIGIN, 'content-type': 'application/json' },
    });
    expect(response.statusCode).toBe(204);
    expect(bench.fake.latest().interrupts).toBe(1);
  });

  it('a body that is not json is refused as a bad request', async () => {
    const { server } = await startServer();
    const response = await server.inject({
      method: 'POST',
      url: '/api/projects',
      headers: { ...SIGNED_IN, origin: ORIGIN, 'content-type': 'application/json' },
      payload: '{not json',
    });
    expect(response.statusCode).toBe(400);
  });

  it('the settings are changed one field at a time and returned whole', async () => {
    const { server } = await startServer();
    const response = await server.inject({
      method: 'POST',
      url: '/api/settings',
      headers: { ...SIGNED_IN, origin: ORIGIN },
      payload: { alertsEnabled: false },
    });
    expect(response.json()).toMatchObject({
      settings: {
        defaultPermissionMode: 'default',
        alertsEnabled: false,
        profiles: { complex: { model: 'opus', effort: 'high' } },
      },
    });
  });

  it('the engine of a session is switched to a profile through the api', async () => {
    const { server, bench } = await startServer();
    const projectId = await registerProject(server, bench);
    const created = await server.inject({
      method: 'POST',
      url: '/api/requests',
      headers: { ...SIGNED_IN, origin: ORIGIN },
      payload: { projectId, text: 'Finish this' },
    });
    const { sessionId } = created.json<{ sessionId: string }>();
    const response = await server.inject({
      method: 'POST',
      url: `/api/sessions/${sessionId}/engine`,
      headers: { ...SIGNED_IN, origin: ORIGIN },
      payload: { profile: 'simple' },
    });
    expect(response.statusCode).toBe(204);
    expect(bench.fake.latest().engines).toEqual([{ model: 'opus', effort: 'medium' }]);
  });

  it('an effort level that does not exist is refused', async () => {
    const { server, bench } = await startServer();
    const projectId = await registerProject(server, bench);
    const created = await server.inject({
      method: 'POST',
      url: '/api/requests',
      headers: { ...SIGNED_IN, origin: ORIGIN },
      payload: { projectId, text: 'Finish this' },
    });
    const { sessionId } = created.json<{ sessionId: string }>();
    const response = await server.inject({
      method: 'POST',
      url: `/api/sessions/${sessionId}/engine`,
      headers: { ...SIGNED_IN, origin: ORIGIN },
      payload: { model: 'opus', effort: 'ultra' },
    });
    expect(response.statusCode).toBe(400);
  });

  it('a permission mode that does not exist is refused', async () => {
    const { server } = await startServer();
    const response = await server.inject({
      method: 'POST',
      url: '/api/settings',
      headers: { ...SIGNED_IN, origin: ORIGIN },
      payload: { defaultPermissionMode: 'bypassPermissions' },
    });
    expect(response.statusCode).toBe(400);
  });

  it('the test alert reaches the alerter', async () => {
    const { server, bench } = await startServer();
    const response = await server.inject({
      method: 'POST',
      url: '/api/alerts/test',
      headers: { ...SIGNED_IN, origin: ORIGIN },
    });
    expect(response.statusCode).toBe(204);
    expect(bench.alerts).toHaveLength(1);
  });

  it('a conversation from the history is listed and adopted through the api', async () => {
    const { server, bench } = await startServer();
    const projectId = await registerProject(server, bench);
    bench.fake.conversations.push({
      claudeSessionId: 'claude-old',
      title: 'Release checks',
      firstPrompt: 'Make them parallel',
      lastModifiedAt: '2026-11-20T10:00:00.000Z',
      createdAt: null,
      gitBranch: null,
      sizeBytes: null,
    });
    const listed = await server.inject({
      url: `/api/projects/${projectId}/conversations`,
      headers: SIGNED_IN,
    });
    expect(listed.json()).toMatchObject({
      conversations: [{ claudeSessionId: 'claude-old', adoptedSessionId: null }],
    });
    const adopted = await server.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/conversations/adopt`,
      headers: { ...SIGNED_IN, origin: ORIGIN },
      payload: { claudeSessionId: 'claude-old' },
    });
    expect(adopted.statusCode).toBe(200);
    expect(adopted.json<{ sessionId: string }>().sessionId).toEqual(expect.any(String));
  });

  it('answering an attention item that does not exist is not found', async () => {
    const { server } = await startServer();
    const response = await server.inject({
      method: 'POST',
      url: '/api/attention/missing/resolve',
      headers: { ...SIGNED_IN, origin: ORIGIN },
      payload: { decision: 'deny' },
    });
    expect(response.statusCode).toBe(404);
  });

  it('the folder listing marks the folders that already have claude code configuration', async () => {
    const { server, bench } = await startServer();
    const response = await server.inject({
      url: `/api/directories?path=${encodeURIComponent(bench.projectPath)}`,
      headers: SIGNED_IN,
    });
    expect(response.json()).toMatchObject({
      path: bench.projectPath,
      entries: [{ name: 'attachments', hasClaudeConfig: false }],
    });
  });
});

describe('the loops of a project', () => {
  it('a project without the loop skill answers that loops are not available', async () => {
    const { server, bench } = await startServer();
    const { project } = (
      await server.inject({
        method: 'POST',
        url: '/api/projects',
        headers: { ...SIGNED_IN, origin: ORIGIN },
        payload: { path: bench.projectPath },
      })
    ).json<{ project: { id: string } }>();

    const listing = await server.inject({
      method: 'GET',
      url: `/api/projects/${project.id}/loops`,
      headers: SIGNED_IN,
    });
    expect(listing.json()).toEqual({ available: false, loops: [], unreadable: [] });

    const missing = await server.inject({
      method: 'GET',
      url: `/api/projects/${project.id}/loops/epic-9`,
      headers: SIGNED_IN,
    });
    expect(missing.statusCode).toBe(404);
  });

  it('the loops of an unknown project are not found', async () => {
    const { server } = await startServer();
    const response = await server.inject({
      method: 'GET',
      url: '/api/projects/nope/loops',
      headers: SIGNED_IN,
    });
    expect(response.statusCode).toBe(404);
  });
});

describe('the skills of a project', () => {
  it('are listed from the folder of the project', async () => {
    const { server, bench } = await startServer();
    mkdirSync(join(bench.projectPath, '.claude', 'skills', 'deliver'), { recursive: true });
    writeFileSync(
      join(bench.projectPath, '.claude', 'skills', 'deliver', 'SKILL.md'),
      '---\nname: deliver\ndescription: Takes a branch to an open review.\n---\n',
    );
    const { project } = (
      await server.inject({
        method: 'POST',
        url: '/api/projects',
        headers: { ...SIGNED_IN, origin: ORIGIN },
        payload: { path: bench.projectPath },
      })
    ).json<{ project: { id: string } }>();

    const response = await server.inject({
      method: 'GET',
      url: `/api/projects/${project.id}/skills`,
      headers: SIGNED_IN,
    });
    expect(response.json()).toEqual({
      skills: [
        {
          name: 'deliver',
          description: 'Takes a branch to an open review.',
          userInvocable: true,
          source: 'project',
          alsoInProject: false,
        },
      ],
    });
  });
});

describe('the work of a project', () => {
  it('a project without the team adapter answers that there is no work to collect', async () => {
    const { server, bench } = await startServer();
    const { project } = (
      await server.inject({
        method: 'POST',
        url: '/api/projects',
        headers: { ...SIGNED_IN, origin: ORIGIN },
        payload: { path: bench.projectPath },
      })
    ).json<{ project: { id: string } }>();

    const latest = await server.inject({
      method: 'GET',
      url: `/api/projects/${project.id}/work`,
      headers: SIGNED_IN,
    });
    expect(latest.json()).toEqual({ available: false, snapshot: null });

    const refreshed = await server.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/work/refresh`,
      headers: { ...SIGNED_IN, origin: ORIGIN },
    });
    expect(refreshed.json()).toEqual({ available: false, snapshot: null });
  });
});

describe('the setup check of a project', () => {
  it('a project without the setup skill answers that there is no check', async () => {
    const { server, bench } = await startServer();
    const { project } = (
      await server.inject({
        method: 'POST',
        url: '/api/projects',
        headers: { ...SIGNED_IN, origin: ORIGIN },
        payload: { path: bench.projectPath },
      })
    ).json<{ project: { id: string } }>();
    const response = await server.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/setup-check`,
      headers: { ...SIGNED_IN, origin: ORIGIN },
    });
    expect(response.json()).toEqual({ available: false, report: null });
  });
});

describe('which build of the panel the service is serving', () => {
  it('has no build id while there is no panel build', async () => {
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

describe('the accounts of the panel, over the api', () => {
  const WRITING = { ...SIGNED_IN, origin: ORIGIN };

  it('an account is added, renamed, put first, checked and removed', async () => {
    const { server } = await startServer();
    const added = await server.inject({
      method: 'POST',
      url: '/api/accounts',
      headers: WRITING,
      payload: { label: 'Personal' },
    });
    const { account, loginCommand } = added.json<{
      account: { id: string; configDirectory: string };
      loginCommand: string;
    }>();
    expect(loginCommand).toBe(`CLAUDE_CONFIG_DIR='${account.configDirectory}' claude`);

    const renamed = await server.inject({
      method: 'POST',
      url: `/api/accounts/${account.id}`,
      headers: WRITING,
      payload: { label: 'Mine' },
    });
    expect(renamed.json()).toMatchObject({ account: { label: 'Mine', enabled: true } });

    const ordered = await server.inject({
      method: 'POST',
      url: '/api/accounts/order',
      headers: WRITING,
      payload: { accountIds: [account.id, 'default'] },
    });
    expect(ordered.json()).toEqual({ accountIds: [account.id, 'default'] });

    const checked = await server.inject({
      method: 'POST',
      url: `/api/accounts/${account.id}/check`,
      headers: WRITING,
    });
    expect(checked.json()).toMatchObject({ account: { identity: null }, loginCommand });

    const removed = await server.inject({
      method: 'DELETE',
      url: `/api/accounts/${account.id}`,
      headers: WRITING,
    });
    expect(removed.statusCode).toBe(204);
    const workspace = await server.inject({
      method: 'GET',
      url: '/api/workspace',
      headers: SIGNED_IN,
    });
    expect(workspace.json<{ accountOrder: string[] }>().accountOrder).toEqual(['default']);
  });

  it('an account without a name, an unknown account and the account of the machine are refused', async () => {
    const { server } = await startServer();
    const unnamed = await server.inject({
      method: 'POST',
      url: '/api/accounts',
      headers: WRITING,
      payload: { label: '  ' },
    });
    expect(unnamed.statusCode).toBe(400);
    const unknown = await server.inject({
      method: 'POST',
      url: '/api/accounts/nope/check',
      headers: WRITING,
    });
    expect(unknown.statusCode).toBe(404);
    const machine = await server.inject({
      method: 'DELETE',
      url: '/api/accounts/default',
      headers: WRITING,
    });
    expect(machine.statusCode).toBe(400);
  });
});

describe('changing a loop from the panel', () => {
  it('a loop that does not exist and a state the loop does not have are refused', async () => {
    const { server, bench } = await startServer();
    const { project } = (
      await server.inject({
        method: 'POST',
        url: '/api/projects',
        headers: { ...SIGNED_IN, origin: ORIGIN },
        payload: { path: bench.projectPath },
      })
    ).json<{ project: { id: string } }>();
    const wrongState = await server.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/loops/epic-9/items/3`,
      headers: { ...SIGNED_IN, origin: ORIGIN },
      payload: { state: 'in progress' },
    });
    expect(wrongState.statusCode).toBe(400);
    const noLoop = await server.inject({
      method: 'POST',
      url: `/api/projects/${project.id}/loops/epic-9/status`,
      headers: { ...SIGNED_IN, origin: ORIGIN },
      payload: { status: 'done' },
    });
    expect(noLoop.statusCode).toBe(404);
  });
});

describe('what the person marks as handled', () => {
  function post(server: FastifyInstance, url: string, payload: unknown) {
    return server.inject({
      method: 'POST',
      url,
      headers: { ...SIGNED_IN, origin: ORIGIN },
      payload: payload as object,
    });
  }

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

  it('a failed session leaves the list when marked, and comes back when restored', async () => {
    const { server, bench } = await startServer();
    const registered = await post(server, '/api/projects', {
      path: bench.projectPath,
      name: 'Shop',
    });
    const projectId = registered.json<{ project: { id: string } }>().project.id;
    const created = await post(server, '/api/requests', {
      projectId,
      text: 'Finish this',
      attachments: [],
    });
    const { sessionId } = created.json<{ sessionId: string }>();
    bench.fake.latest().options.handlers.onEvent({
      type: 'session.failed',
      payload: { sessionId, message: 'boom' },
    });
    const key = `session_failed:${sessionId}`;
    expect((await post(server, '/api/waiting/dismiss', { key })).statusCode).toBe(204);
    const workspace = await server.inject({ url: '/api/workspace', headers: SIGNED_IN });
    expect(Object.keys(workspace.json<{ dismissed: Record<string, string> }>().dismissed)).toEqual([
      key,
    ]);
    expect((await post(server, '/api/waiting/restore', { key })).statusCode).toBe(204);
  });
});

describe('the files of the panel', () => {
  async function serverWithWeb(): Promise<{ server: FastifyInstance; web: string }> {
    const bench = createTestBench();
    const web = mkdtempSync(join(tmpdir(), 'panel-web-'));
    writeFileSync(join(web, 'index.html'), '<title>first</title>');
    const config: DaemonConfig = {
      port: DEFAULT_PORT,
      dataDirectory: bench.projectPath,
      webDistDirectory: web,
      developmentOrigins: [],
      engine: 'claude-code',
      systemAlerts: false,
      watchesSources: false,
      browseRoot: bench.projectPath,
      personalSkillsDirectory: `${bench.projectPath}/none`,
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
    return { server, web };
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

  it('a screen of the panel opened by its address is the page', async () => {
    const { server } = await serverWithWeb();
    const screen = await server.inject({ url: '/sessions/abc', headers: SIGNED_IN });
    expect(screen.statusCode).toBe(200);
    expect(screen.body).toContain('first');
  });
});
