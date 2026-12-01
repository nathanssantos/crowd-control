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
  OBSERVATION_CONFIG_DIRECTORY_HEADER,
  OBSERVATION_PID_HEADER,
  OBSERVATION_ROUTE,
  OBSERVATION_SECRET_HEADER,
  OBSERVATION_TERM_PROGRAM_HEADER,
  SESSION_COOKIE,
} from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { loadOrCreateHookSecret } from '../security.ts';
import {
  FROM_THE_PANEL,
  SIGNED_IN,
  startTestServer,
  TEST_HOST,
  TEST_ORIGIN,
  TEST_TOKEN,
} from '../server-testing.ts';
import { createTestBench } from '../testing.ts';
import type { ObservationServices } from './observation-services.ts';

let server: FastifyInstance | undefined;

interface Started {
  server: FastifyInstance;
  answers: ObservationServices['answers'];
  hookSecret: string;
  settingsFile: string;
  projectId: string;
  projectPath: string;
  workspace: () => Promise<WorkspaceState>;
}

async function start(): Promise<Started> {
  const bench = createTestBench();
  const projectPath = realpathSync(mkdtempSync(join(tmpdir(), 'crowd-control-observed-')));
  const started = await startTestServer(bench, { setup: false });
  server = started.server;
  const { id } = started.manager.registerProject(projectPath, 'Shop');
  return {
    server: started.server,
    answers: started.observation.answers,
    hookSecret: loadOrCreateHookSecret(started.config.dataDirectory),
    settingsFile: join(started.config.claudeConfigDirectory, 'settings.json'),
    projectId: id,
    projectPath,
    workspace: async () =>
      (await started.server.inject({ url: '/api/workspace', headers: SIGNED_IN })).json(),
  };
}

afterEach(async () => {
  await server?.close();
  server = undefined;
});

function hook(event: string, cwd: string, fields: Record<string, unknown> = {}) {
  return { hook_event_name: event, session_id: 't1', cwd, ...fields };
}

function report(
  started: Started,
  headers: Record<string, string>,
  payload: object = hook('UserPromptSubmit', started.projectPath, { prompt: 'Fix the build' }),
) {
  return started.server.inject({ method: 'POST', url: OBSERVATION_ROUTE, headers, payload });
}

describe('the address the hooks of the terminal report to', () => {
  it('records what a hook with the secret reports, and answers with nothing', async () => {
    const started = await start();
    const response = await report(started, {
      host: TEST_HOST,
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

  it('answers with what the assistant says for that hook, after recording it, and with nothing once it stops answering', async () => {
    const started = await start();
    const heard: { termProgram: string | null }[] = [];
    const stop = started.answers.answerWith((_raw, process) => {
      heard.push({ termProgram: process.termProgram });
      return { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: 'Oi.' } };
    });
    const headers = {
      host: TEST_HOST,
      [OBSERVATION_SECRET_HEADER]: started.hookSecret,
      'x-crowd-control-term-program': 'vscode',
    };
    const answered = await report(started, headers, hook('SessionStart', started.projectPath));
    expect(answered.json()).toEqual({
      hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: 'Oi.' },
    });
    expect(heard).toEqual([{ termProgram: 'vscode' }]);
    expect((await started.workspace()).terminals.t1).toBeDefined();
    stop();
    const quiet = await report(started, headers, hook('SessionStart', started.projectPath));
    expect(quiet.statusCode).toBe(204);
  });

  it('a session of a folder that is no project comes with no project, its process, folder of configuration and terminal', async () => {
    const started = await start();
    const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'crowd-control-scratch-')));
    await report(
      started,
      {
        host: TEST_HOST,
        [OBSERVATION_SECRET_HEADER]: started.hookSecret,
        [OBSERVATION_PID_HEADER]: '4242',
        [OBSERVATION_CONFIG_DIRECTORY_HEADER]: '/accounts/elsewhere',
        [OBSERVATION_TERM_PROGRAM_HEADER]: 'vscode',
      },
      hook('UserPromptSubmit', scratch, { prompt: 'Look at this' }),
    );
    expect((await started.workspace()).terminals.t1).toMatchObject({
      id: 't1',
      projectId: null,
      directory: scratch,
      pid: 4242,
      configDirectory: '/accounts/elsewhere',
      accountId: null,
      termProgram: 'vscode',
    });
  });

  it('without the folder header the session runs on the account of the machine', async () => {
    const started = await start();
    await report(started, { host: TEST_HOST, [OBSERVATION_SECRET_HEADER]: started.hookSecret });
    expect((await started.workspace()).terminals.t1).toMatchObject({
      configDirectory: null,
      accountId: 'default',
      termProgram: null,
    });
  });

  it('a folder with letters outside ascii arrives as it was written', async () => {
    const started = await start();
    await report(started, {
      host: TEST_HOST,
      [OBSERVATION_SECRET_HEADER]: started.hookSecret,
      [OBSERVATION_CONFIG_DIRECTORY_HEADER]: Buffer.from('/contas/joão', 'utf8').toString('latin1'),
    });
    expect((await started.workspace()).terminals.t1?.configDirectory).toBe('/contas/joão');
  });

  it.each([
    ['without the secret', {}],
    ['with a wrong secret', { [OBSERVATION_SECRET_HEADER]: 'nope' }],
    ['with the cookie of the screens in place of the secret', { cookie: SIGNED_IN.cookie }],
    ['with the token of the screens as the secret', { [OBSERVATION_SECRET_HEADER]: TEST_TOKEN }],
    ['with the token of the screens in its header', { authorization: `Bearer ${TEST_TOKEN}` }],
  ])('refuses a report %s', async (_how, headers) => {
    const started = await start();
    const response = await report(started, { host: TEST_HOST, ...headers });
    expect(response.statusCode).toBe(403);
    expect((await started.workspace()).terminals).toEqual({});
  });

  it('refuses a report that a web page sent, even with the secret', async () => {
    const started = await start();
    const response = await report(started, {
      host: TEST_HOST,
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

  it('only receives: nothing there reads, and its secret opens nothing of the api', async () => {
    const started = await start();
    const reading = await started.server.inject({
      url: OBSERVATION_ROUTE,
      headers: { host: TEST_HOST, [OBSERVATION_SECRET_HEADER]: started.hookSecret },
    });
    expect(reading.statusCode).toBe(404);
    for (const headers of [
      { cookie: `${SESSION_COOKIE}=${started.hookSecret}` },
      { authorization: `Bearer ${started.hookSecret}` },
    ]) {
      const command = await started.server.inject({
        method: 'POST',
        url: '/api/settings',
        headers: { host: TEST_HOST, origin: TEST_ORIGIN, ...headers },
        payload: { alertsEnabled: false },
      });
      expect(command.statusCode).toBe(401);
    }
  });

  it('a report that tries to approve or to start something changes nothing', async () => {
    const started = await start();
    const response = await report(
      started,
      { host: TEST_HOST, [OBSERVATION_SECRET_HEADER]: started.hookSecret },
      hook('PreToolUse', started.projectPath, { decision: 'allow', text: 'run this' }),
    );
    expect(response.statusCode).toBe(204);
    expect((await started.workspace()).terminals).toEqual({});
  });

  it('a secret of its own is kept apart from the token of the screens', async () => {
    const started = await start();
    expect(started.hookSecret).not.toBe(TEST_TOKEN);
    expect(started.hookSecret.length).toBeGreaterThanOrEqual(32);
  });
});

describe('a reopen the extension performed', () => {
  it('is recorded on the session, and a body out of the contract or an unknown account is refused', async () => {
    const started = await start();
    await report(started, { host: TEST_HOST, [OBSERVATION_SECRET_HEADER]: started.hookSecret });
    const added = await started.server.inject({
      method: 'POST',
      url: '/api/accounts',
      headers: FROM_THE_PANEL,
      payload: { label: 'Home' },
    });
    const home = added.json<{ account: { id: string } }>().account.id;
    const url = '/api/terminal-sessions/t1/account-changed';
    const send = (payload: object) =>
      started.server.inject({ method: 'POST', url, headers: FROM_THE_PANEL, payload });
    expect(
      (await send({ fromAccountId: 'default', toAccountId: home, reason: 'weekly_limit' }))
        .statusCode,
    ).toBe(204);
    expect((await started.workspace()).terminals.t1).toMatchObject({
      accountId: home,
      accountChange: { fromAccountId: 'default', toAccountId: home, reason: 'weekly_limit' },
    });
    expect(
      (await send({ fromAccountId: 'default', toAccountId: home, reason: 'bored' })).statusCode,
    ).toBe(400);
    expect(
      (await send({ fromAccountId: 'default', toAccountId: 'nobody', reason: 'limit_reached' }))
        .statusCode,
    ).toBe(404);
  });
});

describe('the hooks, from the screens', () => {
  it('are shown, installed and undone, always on the file that was shown', async () => {
    const { server: target, settingsFile } = await start();
    mkdirSync(join(settingsFile, '..'), { recursive: true });
    writeFileSync(settingsFile, '{\n  "model": "opus"\n}\n');
    const shown = (await target.inject({ url: '/api/observation', headers: SIGNED_IN })).json<{
      state: string;
      fingerprint: string;
    }>();
    expect(shown.state).toBe('not_installed');
    const installed = await target.inject({
      method: 'POST',
      url: '/api/observation/install',
      headers: FROM_THE_PANEL,
      payload: { fingerprint: shown.fingerprint },
    });
    expect(installed.json()).toMatchObject({ state: 'installed' });
    expect(readFileSync(settingsFile, 'utf8')).toContain(OBSERVATION_CONFIG_DIRECTORY_HEADER);
    const { fingerprint } = installed.json<{ fingerprint: string }>();
    const undone = await target.inject({
      method: 'POST',
      url: '/api/observation/uninstall',
      headers: FROM_THE_PANEL,
      payload: { fingerprint },
    });
    expect(undone.json()).toMatchObject({ state: 'not_installed' });
    expect(readFileSync(settingsFile, 'utf8')).toBe('{\n  "model": "opus"\n}\n');
  });

  it('nothing is written without the cookie, from another site or over a file that changed', async () => {
    const { server: target, settingsFile } = await start();
    const { fingerprint } = (
      await target.inject({ url: '/api/observation', headers: SIGNED_IN })
    ).json<{ fingerprint: string }>();
    const attempts = [
      { headers: { host: TEST_HOST, origin: TEST_ORIGIN }, payload: { fingerprint }, status: 401 },
      {
        headers: { ...SIGNED_IN, origin: 'https://evil.example' },
        payload: { fingerprint },
        status: 403,
      },
      { headers: FROM_THE_PANEL, payload: { fingerprint: 'another' }, status: 400 },
      { headers: FROM_THE_PANEL, payload: {}, status: 400 },
    ];
    for (const { headers, payload, status } of attempts) {
      const response = await target.inject({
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
