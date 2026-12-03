import { emptyWorkspace } from '@crowd-control/core';
import {
  ASSISTANT_IDENTITY_ROUTE,
  DEFAULT_ASSISTANT_SETTINGS,
  itemAnswerRoute,
  itemShownRoute,
  OPEN_IN_CLAUDE_CODE_ROUTE,
  type LevelsFrame,
  STARTING_ASSISTANT_STATUS,
} from '@crowd-control/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { envelopes, FIXTURE_TIME, shopRegistered } from '../testing/fixtures.ts';
import type { ApiClient, EventStreamHandlers } from './client.ts';
import { ApiError } from './errors.ts';
import { createHttpClient } from './httpClient.ts';

class FakeSocket extends EventTarget {
  static readonly opened: FakeSocket[] = [];
  readonly url: string;
  closed = false;

  constructor(url: string) {
    super();
    this.url = url;
    FakeSocket.opened.push(this);
  }

  close() {
    this.closed = true;
  }

  receive(data: unknown) {
    this.dispatchEvent(new MessageEvent('message', { data }));
  }
}

function answer(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const fetchMock = vi.fn<typeof fetch>();
const onUnauthorized = vi.fn<() => void>();

function lastCall(): { path: unknown; init: RequestInit | undefined } {
  const call = fetchMock.mock.calls.at(-1);
  if (!call) throw new Error('the client made no request');
  return { path: call[0], init: call[1] };
}

function sentBody(): unknown {
  const { body } = lastCall().init ?? {};
  if (typeof body !== 'string') throw new Error('the request carried no JSON body');
  return JSON.parse(body);
}

function listeners(): EventStreamHandlers {
  return {
    onOpen: vi.fn<() => void>(),
    onEvent: vi.fn<EventStreamHandlers['onEvent']>(),
    onClose: vi.fn<() => void>(),
  };
}

function onlySocket(): FakeSocket {
  const [socket] = FakeSocket.opened;
  if (!socket) throw new Error('the client opened no socket');
  return socket;
}

describe('http client of the local service', () => {
  beforeEach(() => {
    FakeSocket.opened.splice(0);
    fetchMock.mockReset();
    onUnauthorized.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('WebSocket', FakeSocket);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('asks for the workspace on the same origin, with the cookie', async () => {
    const workspace = { ...emptyWorkspace(), lastEventId: 7 };
    fetchMock.mockResolvedValue(answer(workspace));
    await expect(createHttpClient({ onUnauthorized }).workspace()).resolves.toEqual(workspace);
    expect(lastCall().path).toBe('/api/workspace');
    expect(lastCall().init).toMatchObject({ method: 'GET', credentials: 'same-origin' });
  });

  it('a 401 tells the panel that nobody is signed in and fails with the status', async () => {
    fetchMock.mockResolvedValue(answer({ error: 'unauthorized', message: 'No session.' }, 401));
    const failure = await createHttpClient({ onUnauthorized })
      .workspace()
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ApiError);
    expect(failure).toMatchObject({ status: 401, code: 'unauthorized', message: 'No session.' });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('another error carries the code and the message the service gave', async () => {
    fetchMock.mockResolvedValue(answer({ error: 'conflict', message: 'Already answered.' }, 409));
    const failure = await createHttpClient({ onUnauthorized })
      .removeAccount('a1')
      .catch((error: unknown) => error);
    expect(failure).toMatchObject({ status: 409, code: 'conflict', message: 'Already answered.' });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('an error without the error body of the service still fails with the status', async () => {
    fetchMock.mockResolvedValue(new Response('Bad Gateway', { status: 502 }));
    const failure = await createHttpClient({ onUnauthorized })
      .info()
      .catch((error: unknown) => error);
    expect(failure).toMatchObject({ status: 502, code: 'unknown' });
  });

  it('the server info comes checked against the protocol', async () => {
    fetchMock.mockResolvedValue(answer({ protocolVersion: 2, lastEventId: 3 }));
    await expect(createHttpClient({ onUnauthorized }).info()).resolves.toEqual({
      protocolVersion: 2,
      lastEventId: 3,
    });
    expect(lastCall().path).toBe('/api/info');
  });

  it('listing folders without a path asks for the default folder', async () => {
    fetchMock.mockResolvedValue(answer({ path: '/home/dev', parent: '/home', entries: [] }));
    await createHttpClient({ onUnauthorized }).directories(null);
    expect(lastCall().path).toBe('/api/directories');
  });

  it('listing a folder sends its path encoded', async () => {
    const listing = {
      path: '/home/dev/my shop',
      parent: '/home/dev',
      entries: [{ name: 'src', path: '/home/dev/my shop/src', hasClaudeConfig: false }],
    };
    fetchMock.mockResolvedValue(answer(listing));
    await expect(
      createHttpClient({ onUnauthorized }).directories('/home/dev/my shop'),
    ).resolves.toEqual(listing);
    expect(lastCall().path).toBe('/api/directories?path=%2Fhome%2Fdev%2Fmy%20shop');
  });

  it('registering a project posts the folder and returns the project', async () => {
    const project = { id: 'p1', name: 'Shop', path: '/repos/shop', createdAt: FIXTURE_TIME };
    fetchMock.mockResolvedValue(answer({ project }));
    await expect(
      createHttpClient({ onUnauthorized }).registerProject({ path: '/repos/shop', name: 'Shop' }),
    ).resolves.toEqual(project);
    expect(lastCall().path).toBe('/api/projects');
    expect(lastCall().init).toMatchObject({ method: 'POST', credentials: 'same-origin' });
    expect(sentBody()).toEqual({ path: '/repos/shop', name: 'Shop' });
  });

  it('an account is added by its name, and the answer brings the command to sign in', async () => {
    const account = {
      id: 'acc 2',
      label: 'Pessoal',
      configDirectory: '/home/dev/accounts/acc-2',
      enabled: true,
      allowedProjectIds: null,
      identity: null,
    };
    const answerOfAdd = {
      account,
      loginCommand: 'CLAUDE_CONFIG_DIR=/home/dev/accounts/acc-2 claude',
    };
    fetchMock.mockResolvedValue(Response.json(answerOfAdd));
    expect(await createHttpClient({ onUnauthorized }).addAccount('Pessoal')).toEqual(answerOfAdd);
    expect(lastCall().path).toBe('/api/accounts');
    expect(sentBody()).toEqual({ label: 'Pessoal' });

    fetchMock.mockResolvedValue(Response.json({ account, loginCommand: null }));
    await createHttpClient({ onUnauthorized }).checkAccount('acc 2');
    expect(lastCall().path).toBe('/api/accounts/acc%202/check');
    expect(lastCall().init?.method).toBe('POST');

    fetchMock.mockResolvedValue(Response.json({ account }));
    expect(
      await createHttpClient({ onUnauthorized }).updateAccount('acc 2', { enabled: false }),
    ).toEqual(account);
    expect(lastCall().path).toBe('/api/accounts/acc%202');
    expect(sentBody()).toEqual({ enabled: false });
  });

  it('the order of the accounts is posted whole, and an account is removed by its id', async () => {
    fetchMock.mockResolvedValue(Response.json({ accountIds: ['acc-2', 'default'] }));
    expect(await createHttpClient({ onUnauthorized }).orderAccounts(['acc-2', 'default'])).toEqual([
      'acc-2',
      'default',
    ]);
    expect(lastCall().path).toBe('/api/accounts/order');
    expect(sentBody()).toEqual({ accountIds: ['acc-2', 'default'] });

    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await createHttpClient({ onUnauthorized }).removeAccount('acc 2');
    expect(lastCall().path).toBe('/api/accounts/acc%202');
    expect(lastCall().init?.method).toBe('DELETE');
  });

  it('a loop action posts the new state and answers with the ledger', async () => {
    const ledger = {
      schemaVersion: 1,
      scope: 'epic 9',
      title: 'epic 9',
      status: 'DONE',
      mode: 'performance',
      lastTick: null,
      reportUrl: null,
      limits: { devTotal: null, devPerLane: null, reviewers: null },
      startedAt: null,
      endedAt: null,
      items: [],
      ready: [],
      stuck: {},
      unreadableLines: 0,
      questions: [],
    };
    fetchMock.mockResolvedValue(Response.json({ ledger }));
    expect(
      await createHttpClient({ onUnauthorized }).markLoopItem({
        projectId: 'p1',
        scope: 'epic 9',
        itemNumber: '3',
        state: 'done',
      }),
    ).toEqual(ledger);
    expect(lastCall().path).toBe('/api/projects/p1/loops/epic%209/items/3');
    expect(sentBody()).toEqual({ state: 'done' });

    fetchMock.mockResolvedValue(Response.json({ ledger }));
    await createHttpClient({ onUnauthorized }).setLoopStatus({
      projectId: 'p1',
      scope: 'epic 9',
      status: 'done',
    });
    expect(lastCall().path).toBe('/api/projects/p1/loops/epic%209/status');
    expect(sentBody()).toEqual({ status: 'done' });
  });

  it('a loop is paused, resumed and given another mode at its own addresses', async () => {
    const ledger = {
      schemaVersion: 1,
      scope: 'epic 9',
      title: 'epic 9',
      status: 'PAUSED',
      mode: 'balanced',
      lastTick: null,
      reportUrl: null,
      limits: { devTotal: null, devPerLane: null, reviewers: null },
      startedAt: null,
      endedAt: null,
      items: [],
      ready: [],
      stuck: {},
      unreadableLines: 0,
      questions: [],
    };
    const client = createHttpClient({ onUnauthorized });
    fetchMock.mockImplementation(() => Promise.resolve(answer({ ledger })));
    expect(
      await client.pauseLoop({ projectId: 'p1', scope: 'epic 9', question: 'Which rule?' }),
    ).toEqual(ledger);
    expect(lastCall().path).toBe('/api/projects/p1/loops/epic%209/pause');
    expect(sentBody()).toEqual({ question: 'Which rule?' });
    expect(await client.resumeLoop('p1', 'epic 9')).toEqual(ledger);
    expect(lastCall().path).toBe('/api/projects/p1/loops/epic%209/resume');
    expect(
      await client.setLoopMode({ projectId: 'p1', scope: 'epic 9', mode: 'economic' }),
    ).toEqual(ledger);
    expect(lastCall().path).toBe('/api/projects/p1/loops/epic%209/mode');
    expect(sentBody()).toEqual({ mode: 'economic' });
  });

  it('the loops of a project come from its own address', async () => {
    const listing = { available: true, loops: [], unreadable: ['broken.md'] };
    fetchMock.mockResolvedValue(Response.json(listing));
    expect(await createHttpClient({ onUnauthorized }).loops('p/1')).toEqual(listing);
    expect(lastCall().path).toBe('/api/projects/p%2F1/loops');
  });

  it('one loop is asked by its name, encoded, and comes without the envelope', async () => {
    const ledger = {
      schemaVersion: 1,
      scope: 'epic 9',
      title: 'epic 9 — Supplier form',
      status: 'PAUSED',
      mode: 'performance',
      lastTick: null,
      reportUrl: null,
      limits: { devTotal: null, devPerLane: null, reviewers: null },
      startedAt: null,
      endedAt: null,
      items: [],
      ready: [],
      stuck: {},
      unreadableLines: 0,
      questions: [],
    };
    fetchMock.mockResolvedValue(Response.json({ ledger }));
    expect(await createHttpClient({ onUnauthorized }).loop('p1', 'epic 9')).toEqual(ledger);
    expect(lastCall().path).toBe('/api/projects/p1/loops/epic%209');
  });

  it('a loop that is gone fails with what the service said', async () => {
    fetchMock.mockResolvedValue(answer({ error: 'not_found', message: 'No such loop.' }, 404));
    await expect(createHttpClient({ onUnauthorized }).loop('p1', 'gone')).rejects.toMatchObject({
      status: 404,
      message: 'No such loop.',
    });
  });

  it('the setup check is a post, and answers with the report', async () => {
    const report = {
      checkedAt: '2026-11-25T12:00:00.000Z',
      missingRequired: ['java 21'],
      missingOptional: [],
      missingKeys: [],
      presentKeys: ['GITHUB_TOKEN'],
      fixes: { 'java 21': 'install JDK 21' },
      keysFile: null,
    };
    fetchMock.mockResolvedValue(Response.json({ available: true, report }));
    expect(await createHttpClient({ onUnauthorized }).checkSetup('p1')).toEqual({
      available: true,
      report,
    });
    expect(lastCall().path).toBe('/api/projects/p1/setup-check');
    expect(lastCall().init?.method).toBe('POST');
  });

  it('an answer that breaks the contract is refused instead of reaching the screen', async () => {
    fetchMock.mockResolvedValue(Response.json({ available: 'yes', loops: null }));
    await expect(createHttpClient({ onUnauthorized }).loops('p1')).rejects.toThrow();
  });

  it('a settings change posts only what changed and answers with all the settings and the last event', async () => {
    const settings = { ...emptyWorkspace().settings, alertsEnabled: false };
    fetchMock.mockResolvedValue(Response.json({ settings, lastEventId: 7 }));
    const saved = await createHttpClient({ onUnauthorized }).updateSettings({
      alertsEnabled: false,
    });
    expect(lastCall().path).toBe('/api/settings');
    expect(sentBody()).toEqual({ alertsEnabled: false });
    expect(saved).toEqual({ settings, lastEventId: 7 });
  });

  it('the alert test posts without a body', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await createHttpClient({ onUnauthorized }).testAlert();
    expect(lastCall().path).toBe('/api/alerts/test');
    expect(lastCall().init?.body).toBeUndefined();
  });

  it.each([
    [
      'saveSetupKey',
      (client: ApiClient) =>
        client.saveSetupKey({ projectId: 'p 1', name: 'BOARD_API_TOKEN', body: { value: 'x' } }),
      '/api/projects/p%201/setup/keys/BOARD_API_TOKEN',
      { value: 'x' },
    ],
    [
      'saveSetupIdentity',
      (client: ApiClient) => client.saveSetupIdentity('p1', { login: 'a', emails: ['a@b.test'] }),
      '/api/projects/p1/setup/identity',
      { login: 'a', emails: ['a@b.test'] },
    ],
    [
      'decideSetupNote',
      (client: ApiClient) => client.decideSetupNote('p1', { line: 2, text: 'x', decision: 'move' }),
      '/api/projects/p1/setup/notes',
      { line: 2, text: 'x', decision: 'move' },
    ],
  ])('%s is a post with the body and no answer', async (_name, call, path, body) => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await call(createHttpClient({ onUnauthorized }));
    expect(lastCall().path).toBe(path);
    expect(lastCall().init?.method).toBe('POST');
    expect(sentBody()).toEqual(body);
  });

  it('the setup of a project and its connections are read without running anything', async () => {
    fetchMock.mockResolvedValueOnce(answer({ available: false, details: null }));
    const client = createHttpClient({ onUnauthorized });
    expect(await client.setupDetails('p1')).toEqual({ available: false, details: null });
    expect(lastCall()).toMatchObject({ path: '/api/projects/p1/setup', init: { method: 'GET' } });
    const never = { available: true, checkedAt: null, connections: [] };
    fetchMock.mockResolvedValueOnce(answer(never));
    expect(await client.connections('p1')).toEqual(never);
    expect(lastCall()).toMatchObject({ init: { method: 'GET' } });
    fetchMock.mockResolvedValueOnce(answer(never));
    expect(await client.checkConnections('p1')).toEqual(never);
    expect(lastCall()).toMatchObject({
      path: '/api/projects/p1/connections/check',
      init: { method: 'POST' },
    });
  });

  it('the machine is checked and changed by its own routes', async () => {
    const check = {
      checkedAt: FIXTURE_TIME,
      claudeCode: { path: null, version: null },
      python: { inUse: 'python3', found: null, candidates: [] },
      projectsFolder: { path: '/repos', chosen: false },
      adaptedProjects: [],
    };
    const client = createHttpClient({ onUnauthorized });
    fetchMock.mockResolvedValueOnce(answer(check));
    expect(await client.checkMachine()).toEqual(check);
    const { settings } = emptyWorkspace();
    fetchMock.mockResolvedValueOnce(answer({ settings }));
    expect(await client.choosePython('/usr/bin/python3')).toEqual(settings);
    expect(lastCall().path).toBe('/api/machine/python');
    expect(sentBody()).toEqual({ path: '/usr/bin/python3' });
    fetchMock.mockResolvedValueOnce(answer({ settings }));
    expect(await client.chooseProjectsFolder('/repos')).toEqual(settings);
    expect(lastCall().path).toBe('/api/machine/projects-folder');
  });

  it('a terminal is opened by what it is for, never by a command', async () => {
    const opened = { terminalId: 't1', command: 'claude', directory: '/home/dev' };
    fetchMock.mockResolvedValueOnce(answer(opened));
    const client = createHttpClient({ onUnauthorized });
    const purpose = { kind: 'account_login', accountId: 'a1' } as const;
    expect(await client.openTerminal(purpose)).toEqual(opened);
    expect(lastCall().path).toBe('/api/terminals');
    expect(sentBody()).toEqual({ purpose });
  });

  it('the observation is read, installed and undone at its own addresses, by the fingerprint', async () => {
    const status = {
      state: 'installed',
      settingsFile: '/s.json',
      settingsFileExists: true,
      fingerprint: 'abc',
      hooks: [],
      adds: '{}',
      otherHooks: 0,
      rewritesLayout: false,
      secretFile: '/secret',
      backupDirectory: '/backups',
      hooksDisabled: false,
      claudeVersion: null,
      oldestClaudeVersion: '2.1.332',
      claudeVersionSupported: null,
      lastBackup: null,
      lastEventAt: null,
    };
    const client = createHttpClient({ onUnauthorized });
    fetchMock.mockResolvedValueOnce(answer(status));
    expect(await client.observation()).toEqual(status);
    expect(lastCall()).toMatchObject({ path: '/api/observation', init: { method: 'GET' } });
    fetchMock.mockResolvedValueOnce(answer(status));
    expect(await client.installObservation('abc')).toEqual(status);
    expect(lastCall().path).toBe('/api/observation/install');
    expect(sentBody()).toEqual({ fingerprint: 'abc' });
    fetchMock.mockResolvedValueOnce(answer(status));
    expect(await client.uninstallObservation('abc')).toEqual(status);
    expect(lastCall().path).toBe('/api/observation/uninstall');
    expect(sentBody()).toEqual({ fingerprint: 'abc' });
  });

  it('the event socket opens on the same host, after the given event', () => {
    createHttpClient({ onUnauthorized }).openEvents(41, listeners());
    expect(onlySocket().url).toBe(`ws://${window.location.host}/api/events?after=41`);
  });

  it('a socket message becomes an event, and what is not an event is dropped', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const handlers = listeners();
    createHttpClient({ onUnauthorized }).openEvents(0, handlers);
    const [event] = envelopes(shopRegistered);
    onlySocket().receive(JSON.stringify(event));
    onlySocket().receive('not json');
    onlySocket().receive(JSON.stringify({ id: 2, type: 'from.the.future' }));
    onlySocket().receive(new ArrayBuffer(4));
    expect(handlers.onEvent).toHaveBeenCalledTimes(1);
    expect(handlers.onEvent).toHaveBeenCalledWith(event);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('the socket tells when it opens and when it closes', () => {
    const handlers = listeners();
    createHttpClient({ onUnauthorized }).openEvents(0, handlers);
    onlySocket().dispatchEvent(new Event('open'));
    onlySocket().dispatchEvent(new Event('close'));
    expect(handlers.onOpen).toHaveBeenCalledTimes(1);
    expect(handlers.onClose).toHaveBeenCalledTimes(1);
  });

  it('closing the stream closes the socket', () => {
    createHttpClient({ onUnauthorized }).openEvents(0, listeners()).close();
    expect(onlySocket().closed).toBe(true);
  });

  it('without a token, no request carries an Authorization header', async () => {
    fetchMock.mockResolvedValue(answer(emptyWorkspace()));
    await createHttpClient({ onUnauthorized }).workspace();
    expect(lastCall().init?.headers).toEqual({ Accept: 'application/json' });
  });

  it('with the token of an embedding, every request carries it as a bearer', async () => {
    fetchMock.mockResolvedValue(
      answer({ project: { id: 'p1', name: 'Loja', path: '/w/loja', createdAt: FIXTURE_TIME } }),
    );
    const client = createHttpClient({ onUnauthorized, token: 'the-token' });
    await client.registerProject({ path: '/w/loja' });
    expect(lastCall().init?.headers).toEqual({
      authorization: 'Bearer the-token',
      'Content-Type': 'application/json',
      Accept: 'application/json',
    });
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await client.testAlert();
    expect(lastCall().init?.headers).toEqual({ authorization: 'Bearer the-token' });
  });

  it('with a token, the event socket opens with a ticket asked first', async () => {
    fetchMock.mockResolvedValue(answer({ ticket: 'tk 1', expiresAt: FIXTURE_TIME }));
    createHttpClient({ onUnauthorized, token: 'the-token' }).openEvents(41, listeners());
    expect(FakeSocket.opened).toHaveLength(0);
    expect(lastCall().path).toBe('/api/events/ticket');
    expect(lastCall().init).toMatchObject({ method: 'POST' });
    await vi.waitFor(() => {
      expect(onlySocket().url).toBe(
        `ws://${window.location.host}/api/events?after=41&ticket=tk%201`,
      );
    });
  });

  it('a stream closed before its ticket arrives never opens a socket', async () => {
    let grant: (response: Response) => void = (_response) => undefined;
    fetchMock.mockReturnValue(new Promise((resolve) => (grant = resolve)));
    const stream = createHttpClient({ onUnauthorized, token: 'the-token' }).openEvents(
      0,
      listeners(),
    );
    stream.close();
    grant(answer({ ticket: 'late', expiresAt: FIXTURE_TIME }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(FakeSocket.opened).toHaveLength(0);
  });

  it('a refused ticket ends the stream, so the panel tries again', async () => {
    fetchMock.mockResolvedValue(answer({ error: 'not_signed_in', message: 'no' }, 401));
    const handlers = listeners();
    createHttpClient({ onUnauthorized, token: 'wrong' }).openEvents(0, handlers);
    await vi.waitFor(() => {
      expect(handlers.onClose).toHaveBeenCalledTimes(1);
    });
    expect(FakeSocket.opened).toHaveLength(0);
  });

  it('closing a ticketed stream closes its socket, and a refusal after closing is quiet', async () => {
    fetchMock.mockResolvedValue(answer({ ticket: 'tk', expiresAt: FIXTURE_TIME }));
    const stream = createHttpClient({ onUnauthorized, token: 'the-token' }).openEvents(
      0,
      listeners(),
    );
    await vi.waitFor(() => {
      expect(FakeSocket.opened).toHaveLength(1);
    });
    stream.close();
    expect(onlySocket().closed).toBe(true);
    fetchMock.mockResolvedValue(answer({ error: 'x', message: 'y' }, 500));
    const handlers = listeners();
    createHttpClient({ onUnauthorized, token: 'the-token' }).openEvents(0, handlers).close();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(handlers.onClose).not.toHaveBeenCalled();
  });

  it('reads the assistant, and the talk and stop calls carry what the face asked', async () => {
    const status = { ...STARTING_ASSISTANT_STATUS, state: 'idle', muted: true, reason: null };
    const snapshot = {
      mode: 'scripted',
      settings: DEFAULT_ASSISTANT_SETTINGS,
      wakePhrases: ['ei Case'],
      view: {
        status,
        captions: [],
        persona: null,
        items: [],
        projectVoice: null,
        audioDevices: null,
        front: null,
        windows: {},
      },
    };
    const client = createHttpClient({ onUnauthorized });
    fetchMock.mockResolvedValueOnce(answer(snapshot));
    expect(await client.assistant()).toEqual(snapshot);
    expect(lastCall().path).toBe('/api/assistant');
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await client.assistantTalk('press');
    expect(lastCall().path).toBe('/api/assistant/talk');
    expect(sentBody()).toEqual({ action: 'press' });
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await client.assistantStop();
    expect(lastCall().path).toBe('/api/assistant/stop');
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await client.assistantStop('/dev/shop');
    expect(sentBody()).toEqual({ folder: '/dev/shop' });
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await client.assistantInterrupt('/dev/shop');
    expect(lastCall().path).toBe('/api/assistant/interrupt');
    expect(sentBody()).toEqual({ folder: '/dev/shop' });
  });

  it('the levels come over their own socket, and a frame out of the contract is dropped', () => {
    const onLevels = vi.fn<(frame: LevelsFrame) => void>();
    const onClose = vi.fn<() => void>();
    const stream = createHttpClient({ onUnauthorized }).openAssistantLevels({ onLevels, onClose });
    expect(onlySocket().url).toBe(`ws://${window.location.host}/api/assistant/levels`);
    onlySocket().receive(JSON.stringify({ input: 0.4, output: 0.1, at: 5 }));
    onlySocket().receive(JSON.stringify({ input: 7 }));
    onlySocket().receive(new ArrayBuffer(2));
    expect(onLevels.mock.calls).toEqual([[{ input: 0.4, output: 0.1, at: 5 }]]);
    onlySocket().dispatchEvent(new Event('close'));
    expect(onClose).toHaveBeenCalledTimes(1);
    stream.close();
    expect(onlySocket().closed).toBe(true);
  });

  it('inside the editor, the levels socket opens with a ticket', async () => {
    fetchMock.mockResolvedValue(answer({ ticket: 'tk', expiresAt: FIXTURE_TIME }));
    createHttpClient({ onUnauthorized, token: 'the-token' }).openAssistantLevels({
      onLevels: () => undefined,
      onClose: () => undefined,
    });
    await vi.waitFor(() => {
      expect(onlySocket().url).toBe(`ws://${window.location.host}/api/assistant/levels?ticket=tk`);
    });
  });

  it('opens the conversation in Claude Code, reads an opening, and marks and answers an item', async () => {
    const client = createHttpClient({ onUnauthorized });
    const result = {
      terminalId: 't1',
      sessionId: 's1',
      opened: { terminalId: 't1', inVsCode: true, command: 'claude' },
    };
    fetchMock.mockResolvedValueOnce(answer(result));
    expect(await client.assistantOpenInClaudeCode()).toEqual(result);
    expect(lastCall().path).toBe(OPEN_IN_CLAUDE_CODE_ROUTE);
    fetchMock.mockResolvedValueOnce(
      answer({ terminalId: 't1', command: 'claude', directory: '/d' }),
    );
    expect((await client.terminalOpening('t1')).command).toBe('claude');
    expect(lastCall().path).toBe('/api/terminals/t1');
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await client.assistantItemShown('item 1');
    expect(lastCall().path).toBe(itemShownRoute('item 1'));
    fetchMock.mockResolvedValueOnce(answer({ refusal: null, approved: ['item 1'], denied: [] }));
    await client.assistantAnswerItem('item 1', 'deny');
    expect(lastCall().path).toBe(itemAnswerRoute('item 1'));
    expect(sentBody()).toEqual({ decision: 'deny' });
    fetchMock.mockResolvedValueOnce(answer({ persona: null }));
    await client.changeAssistantIdentity({ name: 'Mestre' });
    expect(lastCall().path).toBe(ASSISTANT_IDENTITY_ROUTE);
    expect(sentBody()).toEqual({ name: 'Mestre' });
  });
});
