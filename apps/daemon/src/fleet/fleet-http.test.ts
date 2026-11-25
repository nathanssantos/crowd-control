import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WorkspaceState } from '@crowd-control/core';
import {
  OBSERVATION_ROUTE,
  OBSERVATION_SECRET_HEADER,
  SESSION_COOKIE,
} from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { type DaemonConfig, DEFAULT_PORT } from '../config.ts';
import { buildServer } from '../http.ts';
import { createLoopReader, loopReaderOptions } from '../loops.ts';
import { createPendingWatcher } from '../pending-watcher.ts';
import { createAccessPolicy, loadOrCreateHookSecret } from '../security.ts';
import { createSetupCheck, setupCheckOptions } from '../setup-check.ts';
import { createTestBench, type TestBench } from '../testing.ts';
import { createWorkReader, workReaderOptions } from '../work.ts';
import { createFleetServices } from './fleet-services.ts';

const TOKEN = 'a-token-that-is-long-enough-for-the-test-0123456789';
const HOST = `127.0.0.1:${String(DEFAULT_PORT)}`;
const ORIGIN = `http://${HOST}`;
const READING = { host: HOST, cookie: `${SESSION_COOKIE}=${TOKEN}` };
const WRITING = { ...READING, origin: ORIGIN };

let server: FastifyInstance | undefined;

interface Started {
  server: FastifyInstance;
  bench: TestBench;
  hookSecret: string;
  settingsFile: string;
  projectId: string;
  projectPath: string;
  workspace: () => Promise<WorkspaceState>;
}

async function start(): Promise<Started> {
  const bench = createTestBench();
  const projectPath = realpathSync(mkdtempSync(join(tmpdir(), 'crowd-control-fleet-')));
  const now = () => new Date();
  const config: DaemonConfig = {
    port: DEFAULT_PORT,
    dataDirectory: bench.projectPath,
    webDistDirectory: join(bench.projectPath, 'no-web-build'),
    developmentOrigins: [],
    engine: 'scripted',
    systemAlerts: false,
    watchesSources: false,
    browseRoot: bench.projectPath,
    personalSkillsDirectory: join(bench.projectPath, 'no-personal-skills'),
    claudeConfigDirectory: join(bench.projectPath, 'claude-home'),
    python: 'python3',
  };
  const manager = bench.newManager();
  const loops = createLoopReader(loopReaderOptions(config));
  const work = createWorkReader(workReaderOptions(config, now));
  const built = await buildServer({
    config,
    access: createAccessPolicy(TOKEN, DEFAULT_PORT, []),
    store: bench.store,
    manager,
    attachments: bench.attachments,
    live: bench.live,
    loops,
    work,
    pendings: createPendingWatcher({ manager, work, loops, now }),
    setup: createSetupCheck(setupCheckOptions(config, now)),
    fleet: createFleetServices({ config, manager, runtime: bench.fake.runtime, now }),
  });
  server = built;
  const { project } = (
    await built.inject({
      method: 'POST',
      url: '/api/projects',
      headers: WRITING,
      payload: { path: projectPath, name: 'Shop' },
    })
  ).json<{ project: { id: string } }>();
  return {
    server: built,
    bench,
    hookSecret: loadOrCreateHookSecret(config.dataDirectory),
    settingsFile: join(config.claudeConfigDirectory, 'settings.json'),
    projectId: project.id,
    projectPath,
    workspace: async () =>
      (await built.inject({ url: '/api/workspace', headers: READING })).json<WorkspaceState>(),
  };
}

afterEach(async () => {
  await server?.close();
  server = undefined;
});

function hook(event: string, cwd: string, fields: Record<string, unknown> = {}) {
  return { hook_event_name: event, session_id: 't1', cwd, ...fields };
}

describe('the address the hooks of the terminal report to', () => {
  async function report(
    started: Started,
    headers: Record<string, string>,
    payload: object = hook('UserPromptSubmit', started.projectPath, { prompt: 'Fix the build' }),
  ) {
    return started.server.inject({ method: 'POST', url: OBSERVATION_ROUTE, headers, payload });
  }

  it('records what a hook with the secret reports, and answers with nothing', async () => {
    const started = await start();
    const response = await report(started, {
      host: HOST,
      [OBSERVATION_SECRET_HEADER]: started.hookSecret,
    });
    expect(response.statusCode).toBe(204);
    expect(response.body).toBe('');
    expect((await started.workspace()).terminals.t1).toMatchObject({
      projectId: started.projectId,
      state: 'working',
      title: 'Fix the build',
    });
  });

  it.each([
    ['without the secret', {}],
    ['with a wrong secret', { [OBSERVATION_SECRET_HEADER]: 'nope' }],
    ['with the cookie of the panel in place of the secret', { cookie: READING.cookie }],
    ['with the token of the panel as the secret', { [OBSERVATION_SECRET_HEADER]: TOKEN }],
  ])('refuses a report %s', async (_how, headers) => {
    const started = await start();
    const response = await report(started, { host: HOST, ...headers });
    expect(response.statusCode).toBe(403);
    expect((await started.workspace()).terminals).toEqual({});
  });

  it('refuses a report that a web page sent, even with the secret', async () => {
    const started = await start();
    const response = await report(started, {
      host: HOST,
      origin: 'https://evil.example',
      [OBSERVATION_SECRET_HEADER]: started.hookSecret,
    });
    expect(response.statusCode).toBe(403);
  });

  it('refuses a report addressed to another host name', async () => {
    const started = await start();
    const response = await report(started, {
      host: 'evil.example',
      [OBSERVATION_SECRET_HEADER]: started.hookSecret,
    });
    expect(response.statusCode).toBe(403);
  });

  it('only receives: nothing there reads, and its secret opens nothing of the panel', async () => {
    const started = await start();
    const reading = await started.server.inject({
      url: OBSERVATION_ROUTE,
      headers: { host: HOST, [OBSERVATION_SECRET_HEADER]: started.hookSecret },
    });
    expect(reading.statusCode).toBe(404);
    const command = await started.server.inject({
      method: 'POST',
      url: '/api/requests',
      headers: {
        host: HOST,
        origin: ORIGIN,
        [OBSERVATION_SECRET_HEADER]: started.hookSecret,
        cookie: `${SESSION_COOKIE}=${started.hookSecret}`,
      },
      payload: { projectId: started.projectId, text: 'Do it' },
    });
    expect(command.statusCode).toBe(401);
    expect(started.bench.fake.started).toEqual([]);
  });

  it('a report that tries to approve or to start something changes nothing', async () => {
    const started = await start();
    const response = await report(
      started,
      { host: HOST, [OBSERVATION_SECRET_HEADER]: started.hookSecret },
      hook('PreToolUse', started.projectPath, { decision: 'allow', text: 'run this' }),
    );
    expect(response.statusCode).toBe(204);
    expect(started.bench.fake.started).toEqual([]);
    expect((await started.workspace()).terminals).toEqual({});
  });

  it('a secret of its own is kept apart from the one of the panel, for the owner only', async () => {
    const started = await start();
    expect(started.hookSecret).not.toBe(TOKEN);
    expect(started.hookSecret.length).toBeGreaterThanOrEqual(32);
  });
});

describe('the hooks, from the panel', () => {
  it('are shown, installed and undone, always on the file that was shown', async () => {
    const { server, settingsFile } = await start();
    mkdirSync(join(settingsFile, '..'), { recursive: true });
    writeFileSync(settingsFile, '{\n  "model": "opus"\n}\n');
    const shown = (await server.inject({ url: '/api/observation', headers: READING })).json<{
      state: string;
      fingerprint: string;
    }>();
    expect(shown.state).toBe('not_installed');
    const installed = await server.inject({
      method: 'POST',
      url: '/api/observation/install',
      headers: WRITING,
      payload: { fingerprint: shown.fingerprint },
    });
    expect(installed.json()).toMatchObject({ state: 'installed' });
    expect(readFileSync(settingsFile, 'utf8')).toContain('SessionStart');
    const { fingerprint } = installed.json<{ fingerprint: string }>();
    const undone = await server.inject({
      method: 'POST',
      url: '/api/observation/uninstall',
      headers: WRITING,
      payload: { fingerprint },
    });
    expect(undone.json()).toMatchObject({ state: 'not_installed' });
    expect(readFileSync(settingsFile, 'utf8')).toBe('{\n  "model": "opus"\n}\n');
  });

  it('nothing is written without the cookie, from another site or over a file that changed', async () => {
    const { server, settingsFile } = await start();
    const { fingerprint } = (
      await server.inject({ url: '/api/observation', headers: READING })
    ).json<{ fingerprint: string }>();
    const attempts = [
      { headers: { host: HOST, origin: ORIGIN }, payload: { fingerprint }, status: 401 },
      {
        headers: { ...READING, origin: 'https://evil.example' },
        payload: { fingerprint },
        status: 403,
      },
      { headers: WRITING, payload: { fingerprint: 'another' }, status: 400 },
      { headers: WRITING, payload: {}, status: 400 },
    ];
    for (const { headers, payload, status } of attempts) {
      const response = await server.inject({
        method: 'POST',
        url: '/api/observation/install',
        headers,
        payload,
      });
      expect(response.statusCode).toBe(status);
    }
    expect(existsSync(settingsFile)).toBe(false);
  });
});

describe('the conversation of a terminal session', () => {
  it('is read, and only for a session the panel follows', async () => {
    const started = await start();
    started.bench.fake.history.push({
      type: 'message.assistant',
      payload: {
        sessionId: 't1',
        messageId: 'm1',
        agentToolUseId: null,
        kind: 'text',
        text: 'Fixed.',
      },
    });
    await started.server.inject({
      method: 'POST',
      url: OBSERVATION_ROUTE,
      headers: { host: HOST, [OBSERVATION_SECRET_HEADER]: started.hookSecret },
      payload: hook('SessionStart', started.projectPath),
    });
    const read = await started.server.inject({
      url: '/api/terminal-sessions/t1/events',
      headers: READING,
    });
    expect(read.json<{ events: unknown[] }>().events).toMatchObject([
      { id: 1, type: 'message.assistant', payload: { text: 'Fixed.' } },
    ]);
    const unknown = await started.server.inject({
      url: '/api/terminal-sessions/another/events',
      headers: READING,
    });
    expect(unknown.statusCode).toBe(404);
  });
});

describe('worktrees, from the panel', () => {
  function git(directory: string, ...argumentsList: string[]) {
    execFileSync(
      'git',
      [
        '-C',
        directory,
        '-c',
        'user.name=tester',
        '-c',
        'user.email=tester@example.test',
        ...argumentsList,
      ],
      { stdio: 'ignore' },
    );
  }

  it('a session opened in one works there, without asking anything to an agent', async () => {
    const { server, bench, projectId, projectPath, workspace } = await start();
    git(projectPath, 'init', '-q', '-b', 'main');
    git(projectPath, 'commit', '-q', '--allow-empty', '-m', 'start');
    const path = `${projectPath}-fix`;
    git(projectPath, 'worktree', 'add', '-q', '-b', 'fix/total', path);
    const opened = await server.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/sessions`,
      headers: WRITING,
      payload: { worktree: path },
    });
    const { sessionId } = opened.json<{ sessionId: string }>();
    expect((await workspace()).sessions[sessionId]).toMatchObject({
      title: 'fix/total',
      state: 'idle',
      main: false,
      directory: path,
    });
    expect(bench.fake.started).toEqual([]);
    await server.inject({
      method: 'POST',
      url: '/api/requests',
      headers: WRITING,
      payload: { projectId, text: 'Go', target: { kind: 'session', sessionId } },
    });
    expect(bench.fake.latest().options.cwd).toBe(path);
    const listing = await server.inject({
      url: `/api/projects/${projectId}/worktrees`,
      headers: READING,
    });
    expect(
      listing.json<{ worktrees: { path: string; sessionIds: string[] }[] }>().worktrees[1],
    ).toMatchObject({ path, sessionIds: [sessionId] });
  });

  it('a folder that is not a worktree of the project opens no session', async () => {
    const { server, projectId, projectPath, workspace } = await start();
    git(projectPath, 'init', '-q', '-b', 'main');
    const response = await server.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/sessions`,
      headers: WRITING,
      payload: { worktree: tmpdir() },
    });
    expect(response.statusCode).toBe(404);
    expect((await workspace()).sessions).toEqual({});
  });

  it('a project without the skill cannot be cleaned, and an empty confirmation is refused', async () => {
    const { server, projectId } = await start();
    const plan = await server.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/worktrees/prune-plan`,
      headers: WRITING,
    });
    expect(plan.statusCode).toBe(400);
    const empty = await server.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/worktrees/prune`,
      headers: WRITING,
      payload: { paths: [] },
    });
    expect(empty.statusCode).toBe(400);
  });
});

describe('heavy work, from the panel', () => {
  it('what the project declares is read from its file', async () => {
    const { server, projectId, projectPath } = await start();
    mkdirSync(join(projectPath, '.claude'));
    writeFileSync(
      join(projectPath, '.claude', 'crowd-control.json'),
      JSON.stringify({ heavyWork: [{ label: 'Gate', command: 'yarn ci' }] }),
    );
    const response = await server.inject({
      url: `/api/projects/${projectId}/heavy-work`,
      headers: READING,
    });
    expect(response.json()).toEqual({
      commands: [{ label: 'Gate', command: 'yarn ci', resources: [] }],
      problem: null,
    });
  });
});

describe('a request in line and a stopped session, from the panel', () => {
  it('what does not wait cannot leave the line, and what did not stop cannot be resumed', async () => {
    const { server, projectId } = await start();
    const { requestId, sessionId } = (
      await server.inject({
        method: 'POST',
        url: '/api/requests',
        headers: WRITING,
        payload: { projectId, text: 'Go' },
      })
    ).json<{ requestId: string; sessionId: string }>();
    const statusOf = async (url: string) =>
      (await server.inject({ method: 'POST', url, headers: WRITING })).statusCode;
    expect(await statusOf(`/api/requests/${requestId}/leave-line`)).toBe(400);
    expect(await statusOf('/api/requests/nope/leave-line')).toBe(404);
    expect(await statusOf(`/api/sessions/${sessionId}/resume`)).toBe(400);
    expect(await statusOf('/api/sessions/nope/resume')).toBe(404);
  });

  it('a request leaves the line when the person takes it out', async () => {
    const { server, projectId, workspace } = await start();
    await server.inject({
      method: 'POST',
      url: '/api/settings',
      headers: WRITING,
      payload: { maxAgentsAtOnce: 1 },
    });
    const send = async (kind: 'main' | 'new') =>
      (
        await server.inject({
          method: 'POST',
          url: '/api/requests',
          headers: WRITING,
          payload: { projectId, text: 'Go', target: { kind } },
        })
      ).json<{ requestId: string }>().requestId;
    await send('main');
    const waiting = await send('new');
    expect((await workspace()).requests[waiting]?.state).toBe('queued');
    const left = await server.inject({
      method: 'POST',
      url: `/api/requests/${waiting}/leave-line`,
      headers: WRITING,
    });
    expect(left.statusCode).toBe(204);
    expect((await workspace()).requests[waiting]?.state).toBe('cancelled');
  });
});
