import { emptyWorkspace } from '@crowd-control/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { envelopes, FIXTURE_TIME, shopStarted } from '../testing/fixtures.ts';
import type { ApiClient, EventStreamHandlers } from './client.ts';
import { ApiError } from './errors.ts';
import { createHttpClient } from './httpClient.ts';

class FakeSocket extends EventTarget {
  static opened: FakeSocket[] = [];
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
    onLive: vi.fn<EventStreamHandlers['onLive']>(),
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
    FakeSocket.opened = [];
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
      .resolveAttention('a1', { decision: 'allow' })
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
    fetchMock.mockResolvedValue(
      answer({ protocolVersion: 1, claudeCodeVersion: null, lastEventId: 3 }),
    );
    await expect(createHttpClient({ onUnauthorized }).info()).resolves.toEqual({
      protocolVersion: 1,
      claudeCodeVersion: null,
      lastEventId: 3,
    });
    expect(lastCall().path).toBe('/api/info');
  });

  it('the events of a session come parsed, and one the protocol does not know is dropped', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const known = envelopes(shopStarted);
    const unknown = {
      id: 9,
      at: FIXTURE_TIME,
      stream: 'test',
      type: 'from.the.future',
      payload: {},
    };
    fetchMock.mockResolvedValue(answer({ events: [...known, unknown] }));
    await expect(createHttpClient({ onUnauthorized }).sessionEvents('s 1')).resolves.toEqual(known);
    expect(lastCall().path).toBe('/api/sessions/s%201/events');
    expect(warn).toHaveBeenCalledTimes(1);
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

  it('creating a request posts text, target and attachments, and returns where it went', async () => {
    fetchMock.mockResolvedValue(answer({ requestId: 'r1', sessionId: 's1' }));
    const body = {
      projectId: 'p1',
      text: 'Finish this',
      target: { kind: 'main' as const },
      attachments: [{ name: 'print.png', mediaType: 'image/png', dataBase64: 'iVBORw0KGgo=' }],
    };
    await expect(createHttpClient({ onUnauthorized }).createRequest(body)).resolves.toEqual({
      requestId: 'r1',
      sessionId: 's1',
    });
    expect(lastCall().path).toBe('/api/requests');
    expect(sentBody()).toEqual(body);
  });

  it('interrupting posts to the session without a body', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await createHttpClient({ onUnauthorized }).interruptSession('s1');
    expect(lastCall().path).toBe('/api/sessions/s1/interrupt');
    expect(lastCall().init).toMatchObject({ method: 'POST' });
    expect(lastCall().init?.body).toBeUndefined();
  });

  it('changing the permission mode posts the mode to the session', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await createHttpClient({ onUnauthorized }).setPermissionMode('s1', 'plan');
    expect(lastCall().path).toBe('/api/sessions/s1/permission-mode');
    expect(sentBody()).toEqual({ mode: 'plan' });
  });

  it('resolving an attention item posts the decision to that item', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await createHttpClient({ onUnauthorized }).resolveAttention('a/1', {
      decision: 'deny',
      message: 'Not yet',
    });
    expect(lastCall().path).toBe('/api/attention/a%2F1/resolve');
    expect(sentBody()).toEqual({ decision: 'deny', message: 'Not yet' });
  });

  it('removing a project deletes it by id', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await createHttpClient({ onUnauthorized }).removeProject('p/1');
    expect(lastCall().path).toBe('/api/projects/p%2F1');
    expect(lastCall().init?.method).toBe('DELETE');
  });

  it('the conversations of a project come from its own address', async () => {
    const conversation = {
      claudeSessionId: 'c1',
      title: 'Supplier form',
      firstPrompt: 'Fix the supplier form',
      lastModifiedAt: '2026-11-25T12:00:00.000Z',
      createdAt: null,
      gitBranch: null,
      sizeBytes: null,
      recentlyActive: false,
      adoptedSessionId: null,
    };
    fetchMock.mockResolvedValue(Response.json({ conversations: [conversation] }));
    const conversations = await createHttpClient({ onUnauthorized }).conversations('p1');
    expect(lastCall().path).toBe('/api/projects/p1/conversations');
    expect(conversations).toEqual([conversation]);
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

  it('checking the sources of a project is a post, and answers with what asks for the person', async () => {
    const pending = {
      id: 'pr-12',
      projectId: 'p1',
      source: 'code',
      kind: 'open_threads',
      reference: '#12',
      title: 'feat: supplier form',
      url: 'https://example.test/shop/pull/12',
      count: 2,
      detail: null,
      stale: false,
    };
    fetchMock.mockResolvedValue(Response.json({ pendings: [pending] }));
    expect(await createHttpClient({ onUnauthorized }).checkPendings('p/1')).toEqual([pending]);
    expect(lastCall().path).toBe('/api/projects/p%2F1/pendings/check');
    expect(lastCall().init?.method).toBe('POST');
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
      await createHttpClient({ onUnauthorized }).markLoopItem('p1', 'epic 9', '3', 'done'),
    ).toEqual(ledger);
    expect(lastCall().path).toBe('/api/projects/p1/loops/epic%209/items/3');
    expect(sentBody()).toEqual({ state: 'done' });

    fetchMock.mockResolvedValue(Response.json({ ledger }));
    await createHttpClient({ onUnauthorized }).setLoopStatus('p1', 'epic 9', 'done');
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
    expect(await client.pauseLoop('p1', 'epic 9', 'Which rule?')).toEqual(ledger);
    expect(lastCall().path).toBe('/api/projects/p1/loops/epic%209/pause');
    expect(sentBody()).toEqual({ question: 'Which rule?' });
    expect(await client.resumeLoop('p1', 'epic 9')).toEqual(ledger);
    expect(lastCall().path).toBe('/api/projects/p1/loops/epic%209/resume');
    expect(await client.setLoopMode('p1', 'epic 9', 'economic')).toEqual(ledger);
    expect(lastCall().path).toBe('/api/projects/p1/loops/epic%209/mode');
    expect(sentBody()).toEqual({ mode: 'economic' });
  });

  it('the board, the actions, a card, its hours and the deliveries come from their own addresses', async () => {
    const client = createHttpClient({ onUnauthorized });
    const rules = { available: false, rules: null };
    fetchMock.mockResolvedValue(answer(rules));
    expect(await client.boardRules('p/1')).toEqual(rules);
    expect(lastCall().path).toBe('/api/projects/p%2F1/work/board');

    const actions = { declared: false, actions: [], problems: [] };
    fetchMock.mockResolvedValue(answer(actions));
    expect(await client.workActions('p1')).toEqual(actions);
    expect(lastCall().path).toBe('/api/projects/p1/work/actions');

    const item = {
      card: {
        key: 'A 1',
        title: 'Card',
        status: 'todo',
        url: null,
        owner: null,
        type: null,
        description: null,
        parent: null,
        children: [],
      },
      readAt: FIXTURE_TIME,
      fromTheBoard: true,
      problem: null,
      reviews: [],
      deliveries: [],
      deliverables: [],
    };
    fetchMock.mockResolvedValue(answer({ item }));
    expect(await client.workItem('p1', 'A 1')).toEqual(item);
    expect(lastCall().path).toBe('/api/projects/p1/work/items/A%201');

    const hours = { available: true, card: 'A 1', entries: [], totalHours: 0, canDelete: true };
    fetchMock.mockResolvedValue(answer(hours));
    expect(await client.workItemHours('p1', 'A 1')).toEqual(hours);
    expect(lastCall().path).toBe('/api/projects/p1/work/items/A%201/hours');

    const deliveries = { available: true, snapshot: null };
    fetchMock.mockImplementation(() => Promise.resolve(answer(deliveries)));
    expect(await client.deliveries('p1')).toEqual(deliveries);
    expect(lastCall().init?.method).toBe('GET');
    expect(await client.measureDeliveries('p1')).toEqual(deliveries);
    expect(lastCall().path).toBe('/api/projects/p1/deliveries/measure');
    expect(lastCall().init?.method).toBe('POST');
  });

  it('the dry run and the deletion of a time entry go to the address of that entry', async () => {
    const client = createHttpClient({ onUnauthorized });
    const entry = { id: '9 1', at: null, hours: 1, description: 'Form' };
    const checked = { previewId: 'deletion-1', hoursCard: 'A-1', entry };
    fetchMock.mockResolvedValue(answer(checked));
    expect(await client.previewHoursDeletion('p1', 'A 1', '9 1', { hoursCard: 'A-1' })).toEqual(
      checked,
    );
    expect(lastCall().path).toBe(
      '/api/projects/p1/work/items/A%201/hours/entries/9%201/delete-preview',
    );
    expect(lastCall().init?.method).toBe('POST');
    expect(lastCall().init?.body).toBe(JSON.stringify({ hoursCard: 'A-1' }));

    fetchMock.mockResolvedValue(answer({ deleted: true, entry }));
    expect(await client.deleteHoursEntry('p1', 'A 1', '9 1', { previewId: 'deletion-1' })).toEqual({
      deleted: true,
      entry,
    });
    expect(lastCall().path).toBe('/api/projects/p1/work/items/A%201/hours/entries/9%201/delete');
    expect(lastCall().init?.body).toBe(JSON.stringify({ previewId: 'deletion-1' }));
  });

  it('checking and making a move send the same from and to, to different addresses', async () => {
    const client = createHttpClient({ onUnauthorized });
    const move = { from: 'todo', to: 'doing' };
    const check = {
      state: 'allowed',
      status: 'todo',
      nextStep: null,
      checkedByTheSkill: true,
      assignsToMe: false,
    };
    fetchMock.mockResolvedValue(answer(check));
    expect(await client.checkCardMove('p1', 'A-1', move)).toEqual(check);
    expect(lastCall().path).toBe('/api/projects/p1/work/items/A-1/move/check');
    expect(sentBody()).toEqual(move);

    const moved = { state: 'moved', status: 'doing', steps: [] };
    fetchMock.mockResolvedValue(answer(moved));
    expect(await client.moveCard('p1', 'A-1', move)).toEqual(moved);
    expect(lastCall().path).toBe('/api/projects/p1/work/items/A-1/move');
    expect(sentBody()).toEqual(move);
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

  it.each([
    ['dismiss', 'dismissWaiting'],
    ['restore', 'restoreWaiting'],
  ] as const)('an item of the waiting list goes to %s by its key', async (path, method) => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await createHttpClient({ onUnauthorized })[method]('p1:code:review_requested:shop:7');
    expect(lastCall().path).toBe(`/api/waiting/${path}`);
    expect(lastCall().init?.method).toBe('POST');
    expect(lastCall().init?.body).toBe(JSON.stringify({ key: 'p1:code:review_requested:shop:7' }));
  });

  it('the times measured in a project come by their key', async () => {
    const timing = {
      key: 'agent:code-review',
      kind: 'agent',
      label: 'code-review',
      typicalMs: 720000,
      shortestMs: 480000,
      longestMs: 900000,
      runs: 3,
      lastAt: '2026-11-25T12:00:00.000Z',
    };
    fetchMock.mockResolvedValue(Response.json({ timings: { [timing.key]: timing } }));
    expect(await createHttpClient({ onUnauthorized }).timings('p1')).toEqual({
      [timing.key]: timing,
    });
    expect(lastCall().path).toBe('/api/projects/p1/timings');
  });

  it('the permission policy of a project is read and checked', async () => {
    const policy = { declared: true, initialMode: 'plan', deny: ['WebFetch'], problems: [] };
    fetchMock.mockResolvedValue(Response.json(policy));
    expect(await createHttpClient({ onUnauthorized }).permissionPolicy('p1')).toEqual(policy);
    expect(lastCall().path).toBe('/api/projects/p1/permission-policy');
  });

  it('the skills of a project come as a plain list', async () => {
    const skill = {
      name: 'deliver',
      description: 'Takes a finished branch to an open review.',
      userInvocable: true,
      source: 'project',
      alsoInProject: false,
    };
    fetchMock.mockResolvedValue(Response.json({ skills: [skill] }));
    expect(await createHttpClient({ onUnauthorized }).skills('p1')).toEqual([skill]);
    expect(lastCall().path).toBe('/api/projects/p1/skills');
  });

  it('the last collection of tasks is read without collecting', async () => {
    fetchMock.mockResolvedValue(Response.json({ available: true, snapshot: null }));
    expect(await createHttpClient({ onUnauthorized }).work('p1')).toEqual({
      available: true,
      snapshot: null,
    });
    expect(lastCall().path).toBe('/api/projects/p1/work');
    expect(lastCall().init?.method).toBe('GET');
  });

  it('a new collection of tasks is a post without a body', async () => {
    fetchMock.mockResolvedValue(Response.json({ available: false, snapshot: null }));
    expect(await createHttpClient({ onUnauthorized }).refreshWork('p1')).toEqual({
      available: false,
      snapshot: null,
    });
    expect(lastCall().path).toBe('/api/projects/p1/work/refresh');
    expect(lastCall().init?.method).toBe('POST');
    expect(lastCall().init?.body).toBeUndefined();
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
    fetchMock.mockResolvedValue(Response.json({ available: 'yes', snapshot: null }));
    await expect(createHttpClient({ onUnauthorized }).work('p1')).rejects.toThrow();
  });

  it('adopting a conversation posts the choice and answers with the session', async () => {
    fetchMock.mockResolvedValue(Response.json({ sessionId: 's9' }));
    const body = { claudeSessionId: 'c1', mode: 'fork', main: false } as const;
    const adopted = await createHttpClient({ onUnauthorized }).adoptConversation('p1', body);
    expect(lastCall().path).toBe('/api/projects/p1/conversations/adopt');
    expect(sentBody()).toEqual(body);
    expect(adopted).toEqual({ sessionId: 's9' });
  });

  it('a settings change posts only what changed and answers with all the settings', async () => {
    const settings = { ...emptyWorkspace().settings, alertsEnabled: false };
    fetchMock.mockResolvedValue(Response.json({ settings }));
    const saved = await createHttpClient({ onUnauthorized }).updateSettings({
      alertsEnabled: false,
    });
    expect(lastCall().path).toBe('/api/settings');
    expect(sentBody()).toEqual({ alertsEnabled: false });
    expect(saved).toEqual(settings);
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
      (client: ApiClient) => client.saveSetupKey('p 1', 'BOARD_API_TOKEN', { value: 'x' }),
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
    expect(sentBody()).toEqual({ purpose });
    fetchMock.mockResolvedValueOnce(answer({ openings: [] }));
    expect(await client.terminalOpenings()).toEqual([]);
  });

  it('the address of an attachment is relative to the same origin', () => {
    expect(createHttpClient({ onUnauthorized }).attachmentUrl('att 1')).toBe(
      '/api/attachments/att%201',
    );
  });

  it('the event socket opens on the same host, after the given event', () => {
    createHttpClient({ onUnauthorized }).openEvents(41, listeners());
    expect(onlySocket().url).toBe(`ws://${window.location.host}/api/events?after=41&live=1`);
  });

  it('a socket message becomes an event, and what is not an event is dropped', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const handlers = listeners();
    createHttpClient({ onUnauthorized }).openEvents(0, handlers);
    const [event] = envelopes(shopStarted);
    onlySocket().receive(JSON.stringify(event));
    onlySocket().receive('not json');
    onlySocket().receive(JSON.stringify({ id: 2, type: 'from.the.future' }));
    onlySocket().receive(new ArrayBuffer(4));
    expect(handlers.onEvent).toHaveBeenCalledTimes(1);
    expect(handlers.onEvent).toHaveBeenCalledWith(event);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('a live frame reaches its own listener and never the event listener', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const handlers = listeners();
    createHttpClient({ onUnauthorized }).openEvents(0, handlers);
    const frame = {
      live: 'activity',
      sessionId: 's1',
      agentToolUseId: null,
      activity: { kind: 'thinking', tokens: 1240 },
    };
    onlySocket().receive(JSON.stringify(frame));
    onlySocket().receive(JSON.stringify({ live: 'from.the.future', sessionId: 's1' }));
    expect(handlers.onLive).toHaveBeenCalledTimes(1);
    expect(handlers.onLive).toHaveBeenCalledWith(frame);
    expect(handlers.onEvent).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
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
});
