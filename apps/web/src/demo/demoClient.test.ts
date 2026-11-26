import {
  accountInUse,
  accountsInOrder,
  applyToWorkspace,
  emptyWorkspace,
  limitsInEffect,
  loopFlow,
  loopStatus,
  openLoopQuestions,
  waitingCount,
  type WorkspaceState,
} from '@crowd-control/core';
import type { EventEnvelope, LiveFrame } from '@crowd-control/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../api/client.ts';
import { PNG_BASE64 } from '../testing/files.ts';
import { createDemoClient } from './demoClient.ts';
import { LOJA_PROJECT_ID, LOJA_SESSION_ID } from './demoScript.ts';

const PACE_MS = 10;
const WHOLE_SCRIPT_MS = PACE_MS * 200;

interface Listening {
  events: EventEnvelope[];
  workspace: () => WorkspaceState;
  types: () => string[];
}

function listen(client: ApiClient, after = 0): Listening {
  const events: EventEnvelope[] = [];
  client.openEvents(after, {
    onOpen: () => undefined,
    onEvent: (event) => events.push(event),
    onLive: () => undefined,
    onClose: () => undefined,
  });
  return {
    events,
    workspace: () => events.reduce(applyToWorkspace, emptyWorkspace()),
    types: () => events.map((event) => event.type),
  };
}

async function playUntilItWaits(): Promise<{ client: ApiClient; heard: Listening }> {
  const client = createDemoClient({ paceMs: PACE_MS });
  const heard = listen(client);
  await vi.advanceTimersByTimeAsync(WHOLE_SCRIPT_MS);
  return { client, heard };
}

async function resolved(command: Promise<unknown>): Promise<void> {
  await vi.advanceTimersByTimeAsync(WHOLE_SCRIPT_MS);
  await command;
}

async function answerOf<T>(command: Promise<T>): Promise<T> {
  const answer = command.then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  );
  await vi.advanceTimersByTimeAsync(WHOLE_SCRIPT_MS);
  const settled = await answer;
  if ('error' in settled) throw settled.error as Error;
  return settled.value;
}

function openAttentionIds(heard: Listening): string[] {
  return Object.keys(heard.workspace().attention);
}

describe('demo client', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts with two projects and the sessions that already finished', async () => {
    const client = createDemoClient({ paceMs: PACE_MS });
    const pending = client.workspace();
    await vi.advanceTimersByTimeAsync(WHOLE_SCRIPT_MS);
    const workspace = await pending;
    expect(Object.values(workspace.projects).map((project) => project.name)).toEqual([
      'Loja',
      'Estoque',
    ]);
    expect(workspace.sessions['session-estoque-main']).toMatchObject({ main: true, state: 'idle' });
    expect(workspace.sessions['session-loja-vitrine']).toMatchObject({
      main: false,
      state: 'idle',
    });
  });

  it('plays the session through the event socket and stops with two items waiting', async () => {
    const { heard } = await playUntilItWaits();
    const workspace = heard.workspace();
    expect(Object.values(workspace.attention).map((item) => item.kind)).toEqual([
      'permission',
      'question',
    ]);
    expect(workspace.sessions[LOJA_SESSION_ID]?.state).toBe('waiting');
    expect(heard.events.map((event) => event.id)).toEqual(
      heard.events.map((_event, index) => index + 1),
    );
  });

  it('one answered item keeps the script waiting for the other', async () => {
    const { client, heard } = await playUntilItWaits();
    const [first] = openAttentionIds(heard);
    await resolved(client.resolveAttention(first ?? '', { decision: 'allow' }));
    expect(heard.types().filter((type) => type === 'attention.resolved')).toHaveLength(1);
    expect(heard.workspace().sessions[LOJA_SESSION_ID]?.state).toBe('waiting');
  });

  it('answering every item emits each resolution and lets the script finish', async () => {
    const { client, heard } = await playUntilItWaits();
    for (const attentionId of openAttentionIds(heard)) {
      await resolved(client.resolveAttention(attentionId, { decision: 'allow' }));
    }
    const blocked = Object.values(heard.workspace().attention);
    expect(blocked.map((item) => item.origin)).toEqual(['auto_denied']);
    for (const item of blocked) {
      await resolved(client.resolveAttention(item.id, { decision: 'deny' }));
    }
    const workspace = heard.workspace();
    expect(workspace.attention).toEqual({});
    expect(workspace.sessions[LOJA_SESSION_ID]).toMatchObject({ state: 'idle', costUsd: 0.42 });
    expect(heard.types().at(-1)).toBe('usage.rate_limited');
  });

  it('answering an item that is not open fails as not found', async () => {
    const { client } = await playUntilItWaits();
    const failure = client
      .resolveAttention('never-raised', { decision: 'allow' })
      .catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(WHOLE_SCRIPT_MS);
    await expect(failure).resolves.toMatchObject({ status: 404 });
  });

  it('interrupting the session aborts what waits and stops the script', async () => {
    const { client, heard } = await playUntilItWaits();
    await resolved(client.interruptSession(LOJA_SESSION_ID));
    const workspace = heard.workspace();
    expect(workspace.attention).toEqual({});
    expect(workspace.sessions[LOJA_SESSION_ID]?.state).toBe('idle');
    expect(Object.values(workspace.requests).map((request) => request.state)).toContain(
      'cancelled',
    );
    const turnsOfTheSession = heard.events.flatMap((event) =>
      event.type === 'turn.finished' && event.payload.sessionId === LOJA_SESSION_ID
        ? [event.payload.outcome]
        : [],
    );
    expect(turnsOfTheSession).toEqual(['interrupted']);
  });

  it('a request to the project agent emits the request and the message with its attachment', async () => {
    const { client, heard } = await playUntilItWaits();
    const sent = client.createRequest({
      projectId: 'project-estoque',
      text: 'Count the stock',
      attachments: [{ name: 'print.png', mediaType: 'image/png', dataBase64: PNG_BASE64 }],
    });
    await vi.advanceTimersByTimeAsync(WHOLE_SCRIPT_MS);
    const { requestId, sessionId } = await sent;
    expect(sessionId).toBe('session-estoque-main');
    const request = heard.workspace().requests[requestId];
    expect(request).toMatchObject({ text: 'Count the stock', sessionId, state: 'done' });
    const message = heard.events.find(
      (event) => event.type === 'message.user' && event.payload.requestId === requestId,
    );
    expect(message).toBeDefined();
    const [attachment] = request?.attachments ?? [];
    expect(client.attachmentUrl(attachment?.id ?? '')).toBe(`data:image/png;base64,${PNG_BASE64}`);
  });

  it('a request for a new session starts a session that is not the project agent', async () => {
    const { client, heard } = await playUntilItWaits();
    const sent = client.createRequest({
      projectId: 'project-loja',
      text: 'Check the cart',
      target: { kind: 'new' },
    });
    await vi.advanceTimersByTimeAsync(WHOLE_SCRIPT_MS);
    const { sessionId } = await sent;
    expect(heard.workspace().sessions[sessionId]).toMatchObject({
      main: false,
      title: 'Check the cart',
      state: 'idle',
    });
    expect(heard.workspace().projects['project-loja']?.mainSessionId).toBe(LOJA_SESSION_ID);
  });

  it('a request for a project that does not exist fails as not found', async () => {
    const { client } = await playUntilItWaits();
    const failure = client
      .createRequest({ projectId: 'gone', text: 'x' })
      .catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(WHOLE_SCRIPT_MS);
    await expect(failure).resolves.toMatchObject({ status: 404 });
  });

  it('a socket opened after some events replays only the later ones', async () => {
    const { client, heard } = await playUntilItWaits();
    const seen = heard.events.length;
    const late = listen(client, seen - 3);
    await vi.advanceTimersByTimeAsync(PACE_MS);
    expect(late.events.map((event) => event.id)).toEqual([seen - 2, seen - 1, seen]);
  });

  it('a closed socket hears nothing more', async () => {
    const client = createDemoClient({ paceMs: PACE_MS });
    const events: EventEnvelope[] = [];
    client
      .openEvents(0, {
        onOpen: () => undefined,
        onEvent: (event) => events.push(event),
        onLive: () => undefined,
        onClose: () => undefined,
      })
      .close();
    await vi.advanceTimersByTimeAsync(WHOLE_SCRIPT_MS);
    expect(events).toEqual([]);
  });

  it('the history of a session brings only the events of that session', async () => {
    const { client } = await playUntilItWaits();
    const pending = client.sessionEvents(LOJA_SESSION_ID);
    await vi.advanceTimersByTimeAsync(PACE_MS * 20);
    const history = await pending;
    expect(history.length).toBeGreaterThan(10);
    expect(history.every((event) => event.stream === `session:${LOJA_SESSION_ID}`)).toBe(true);
  });

  it('a registered project takes the name of its folder unless one is given', async () => {
    const { client, heard } = await playUntilItWaits();
    const unnamed = client.registerProject({ path: '/home/dev/projetos/painel-de-vendas' });
    const named = client.registerProject({ path: '/home/dev/projetos/rascunhos', name: 'Drafts' });
    await vi.advanceTimersByTimeAsync(PACE_MS * 20);
    expect((await unnamed).name).toBe('painel-de-vendas');
    expect((await named).name).toBe('Drafts');
    expect(Object.keys(heard.workspace().projects)).toHaveLength(4);
  });

  it('changing the permission mode emits the change', async () => {
    const { client, heard } = await playUntilItWaits();
    await resolved(client.setPermissionMode(LOJA_SESSION_ID, 'plan'));
    expect(heard.workspace().sessions[LOJA_SESSION_ID]?.permissionMode).toBe('plan');
  });

  it('the folder browser starts at home and walks down and up', async () => {
    const client = createDemoClient({ paceMs: PACE_MS });
    const home = client.directories(null);
    const projects = client.directories('/home/dev/projetos');
    const root = client.directories('/');
    await vi.advanceTimersByTimeAsync(PACE_MS * 20);
    expect(await home).toMatchObject({ path: '/home/dev', parent: '/home' });
    expect((await projects).entries.find((entry) => entry.name === 'loja')).toEqual({
      name: 'loja',
      path: '/home/dev/projetos/loja',
      hasClaudeConfig: true,
    });
    expect(await root).toMatchObject({ parent: null, entries: [{ path: '/home' }] });
  });

  it('the screenshot of the scripted request is a png the browser can show', () => {
    const client = createDemoClient({ paceMs: PACE_MS });
    expect(client.attachmentUrl('attachment-print-revisao')).toMatch(
      /^data:image\/png;base64,iVBORw0KGgo/,
    );
  });

  it('the server info reports the last event', async () => {
    const { client, heard } = await playUntilItWaits();
    const pending = client.info();
    await vi.advanceTimersByTimeAsync(PACE_MS * 20);
    expect((await pending).lastEventId).toBe(heard.events.length);
  });

  it('a new turn of a session that already exists reports its details again without losing them', async () => {
    const { client, heard } = await playUntilItWaits();
    const sessionsBefore = Object.keys(heard.workspace().sessions);
    await resolved(client.setPermissionMode('session-estoque-main', 'plan'));
    const sent = client.createRequest({ projectId: 'project-estoque', text: 'Count again' });
    await vi.advanceTimersByTimeAsync(WHOLE_SCRIPT_MS);
    await sent;
    const reports = heard.events.flatMap((event) =>
      event.type === 'session.initialized' && event.payload.sessionId === 'session-estoque-main'
        ? [event.payload]
        : [],
    );
    expect(reports).toHaveLength(2);
    expect(reports[1]).toMatchObject({ permissionMode: 'plan', skills: reports[0]?.skills });
    expect(Object.keys(heard.workspace().sessions)).toEqual(sessionsBefore);
  });

  it('the script also sends live frames, which are not events', async () => {
    const client = createDemoClient({ paceMs: PACE_MS });
    const frames: LiveFrame[] = [];
    const events: EventEnvelope[] = [];
    client.openEvents(0, {
      onOpen: () => undefined,
      onEvent: (event) => events.push(event),
      onLive: (frame) => frames.push(frame),
      onClose: () => undefined,
    });
    await vi.advanceTimersByTimeAsync(WHOLE_SCRIPT_MS);
    const kinds = frames.flatMap((frame) =>
      frame.live === 'activity' ? [frame.activity.kind] : [],
    );
    expect(kinds).toEqual(['requesting', 'thinking', 'tool_progress']);
    expect(events.every((event) => typeof event.id === 'number')).toBe(true);
  });

  it('lists the conversations of a project and marks the one adopted', async () => {
    const client = createDemoClient({ paceMs: PACE_MS });
    const heard = listen(client);
    const before = client.conversations(LOJA_PROJECT_ID);
    await vi.advanceTimersByTimeAsync(WHOLE_SCRIPT_MS);
    const [recent] = await before;
    if (!recent) throw new Error('the demo listed no conversation');
    expect(recent).toMatchObject({ recentlyActive: true, adoptedSessionId: null });

    const adoption = client.adoptConversation(LOJA_PROJECT_ID, {
      claudeSessionId: recent.claudeSessionId,
      mode: 'fork',
      main: false,
    });
    await vi.advanceTimersByTimeAsync(WHOLE_SCRIPT_MS);
    const { sessionId } = await adoption;
    expect(heard.workspace().sessions[sessionId]).toMatchObject({
      main: false,
      forkOnResume: true,
      title: recent.title,
    });
    const notices = heard.events.flatMap((event) =>
      event.type === 'session.notice' && event.payload.sessionId === sessionId
        ? [event.payload.code]
        : [],
    );
    expect(notices).toEqual(['history_imported']);

    const after = client.conversations(LOJA_PROJECT_ID);
    await vi.advanceTimersByTimeAsync(WHOLE_SCRIPT_MS);
    expect((await after)[0]?.adoptedSessionId).toBe(sessionId);
  });

  it('adopting a conversation that does not exist fails as not found', async () => {
    const client = createDemoClient({ paceMs: PACE_MS });
    const failure = client
      .adoptConversation(LOJA_PROJECT_ID, { claudeSessionId: 'never-existed' })
      .catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(WHOLE_SCRIPT_MS);
    await expect(failure).resolves.toMatchObject({ status: 404 });
  });

  it('a change of settings is emitted, and the default mode reaches every session', async () => {
    const { client, heard } = await playUntilItWaits();
    await resolved(client.updateSettings({ defaultPermissionMode: 'auto' }));
    const workspace = heard.workspace();
    expect(workspace.settings.defaultPermissionMode).toBe('auto');
    expect(workspace.settings.alertsEnabled).toBe(true);
    expect(Object.values(workspace.sessions).map((session) => session.permissionMode)).toEqual(
      Object.values(workspace.sessions).map(() => 'auto'),
    );
  });

  it('a change that is not the default mode leaves the sessions alone', async () => {
    const { client, heard } = await playUntilItWaits();
    const before = heard.types().length;
    await resolved(client.updateSettings({ alertsEnabled: false }));
    expect(heard.types().slice(before)).toEqual(['workspace.settings_changed']);
    expect(heard.workspace().settings.alertsEnabled).toBe(false);
  });

  it('a request with an effort keeps the model and leaves the session on its own engine', async () => {
    const { client, heard } = await playUntilItWaits();
    await resolved(
      client.createRequest({
        projectId: LOJA_PROJECT_ID,
        text: 'Go deeper',
        target: { kind: 'session', sessionId: LOJA_SESSION_ID },
        effort: 'max',
      }),
    );
    expect(heard.workspace().sessions[LOJA_SESSION_ID]).toMatchObject({
      profile: 'custom',
      chosenModel: 'opus',
      chosenEffort: 'max',
    });
    await resolved(
      client.createRequest({
        projectId: LOJA_PROJECT_ID,
        text: 'Back to simple',
        target: { kind: 'session', sessionId: LOJA_SESSION_ID },
        effort: 'medium',
      }),
    );
    expect(heard.workspace().sessions[LOJA_SESSION_ID]).toMatchObject({
      profile: 'simple',
      chosenEffort: 'medium',
    });
  });

  it('a request with a profile records the engine chosen for its session', async () => {
    const { client, heard } = await playUntilItWaits();
    const creation = client.createRequest({
      projectId: LOJA_PROJECT_ID,
      text: 'Log two hours',
      target: { kind: 'new' },
      profile: 'simple',
    });
    await vi.advanceTimersByTimeAsync(WHOLE_SCRIPT_MS);
    const { sessionId } = await creation;
    expect(heard.workspace().sessions[sessionId]).toMatchObject({
      profile: 'simple',
      chosenEffort: 'medium',
    });
  });

  it('a removed project leaves the workspace', async () => {
    const { client, heard } = await playUntilItWaits();
    await resolved(client.removeProject(LOJA_PROJECT_ID));
    expect(heard.workspace().projects[LOJA_PROJECT_ID]).toBeUndefined();
  });

  it('the shop has a loop for every state the list can show', async () => {
    const client = createDemoClient({ paceMs: PACE_MS });
    const loops = client.loops(LOJA_PROJECT_ID);
    await resolved(loops);
    const listing = await loops;
    expect(listing.available).toBe(true);
    const now = new Date();
    expect(new Set(listing.loops.map((loop) => loopStatus(loop, now).kind))).toEqual(
      new Set(['waiting', 'running', 'stalled', 'planned', 'paused', 'done']),
    );
  });

  it('the loop that waits comes with its questions and items in every state', async () => {
    const client = createDemoClient({ paceMs: PACE_MS });
    const ledger = client.loop(LOJA_PROJECT_ID, 'epic-12');
    await resolved(ledger);
    const flow = loopFlow(await ledger);
    expect(openLoopQuestions(await ledger).length).toBeGreaterThan(0);
    expect(new Set(flow.nodes.map((node) => node.state))).toEqual(
      new Set(['done', 'running', 'ready', 'pending', 'blocked']),
    );
  });

  it('an item given as done and a loop concluded stay so on the next reading', async () => {
    const client = createDemoClient({ paceMs: PACE_MS });
    const marked = client.markLoopItem(LOJA_PROJECT_ID, 'epic-12', '5', 'done');
    await resolved(marked);
    expect((await marked).items.find((item) => item.number === '5')?.state).toBe('done');
    const closed = client.setLoopStatus(LOJA_PROJECT_ID, 'epic-12', 'done');
    await resolved(closed);
    const listing = client.loops(LOJA_PROJECT_ID);
    await resolved(listing);
    const summary = (await listing).loops.find((loop) => loop.scope === 'epic-12');
    expect(summary === undefined ? null : loopStatus(summary, new Date()).kind).toBe('done');
  });

  it('a loop that runs right now refuses to be changed from the panel', async () => {
    const client = createDemoClient({ paceMs: PACE_MS });
    const refusal = client
      .setLoopStatus(LOJA_PROJECT_ID, 'divida-td-061', 'done')
      .catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(WHOLE_SCRIPT_MS);
    await expect(refusal).resolves.toMatchObject({ status: 400 });
  });

  it('a loop the shop does not have fails as not found, and the other project has no loop skill', async () => {
    const client = createDemoClient({ paceMs: PACE_MS });
    const failure = client.loop(LOJA_PROJECT_ID, 'epic-0').catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(WHOLE_SCRIPT_MS);
    await expect(failure).resolves.toMatchObject({ status: 404 });
    const other = client.loops('project-estoque');
    await resolved(other);
    expect(await other).toEqual({ available: false, loops: [], unreadable: [] });
  });

  it('the shop offers its own skills and the personal ones, and the other project only the personal', async () => {
    const client = createDemoClient({ paceMs: PACE_MS });
    const shop = client.skills(LOJA_PROJECT_ID);
    const other = client.skills('project-estoque');
    await resolved(Promise.all([shop, other]));
    expect(new Set((await shop).map((skill) => skill.source))).toEqual(
      new Set(['project', 'personal']),
    );
    expect((await other).map((skill) => skill.source)).toEqual(['personal']);
  });

  it('the tasks of the shop are empty until collected, and a collection brings cards and reviews', async () => {
    const client = createDemoClient({ paceMs: PACE_MS });
    const before = client.work(LOJA_PROJECT_ID);
    await resolved(before);
    expect(await before).toEqual({ available: true, snapshot: null });
    const collection = client.refreshWork(LOJA_PROJECT_ID);
    await resolved(collection);
    const { snapshot } = await collection;
    expect(snapshot?.items.length).toBeGreaterThan(0);
    expect(snapshot?.reviews.length).toBeGreaterThan(0);
    expect(snapshot?.items.some((item) => !snapshot.board.columns.includes(item.status))).toBe(
      true,
    );
    const after = client.work(LOJA_PROJECT_ID);
    await resolved(after);
    expect((await after).snapshot).toEqual(snapshot);
    const other = client.work('project-estoque');
    await resolved(other);
    expect(await other).toEqual({ available: false, snapshot: null });
  });

  it('a card of the shop opens with its hours, moves, and a column that asks for fields refuses', async () => {
    const client = createDemoClient({ paceMs: PACE_MS });
    const { rules } = await answerOf(client.boardRules(LOJA_PROJECT_ID));
    expect(rules?.columns.at(-1)?.closed).toBe('final_status');
    expect((await answerOf(client.workActions(LOJA_PROJECT_ID))).actions).not.toEqual([]);
    expect(
      (await answerOf(client.workItem(LOJA_PROJECT_ID, 'LOJA-31'))).card.children,
    ).toHaveLength(2);
    expect((await answerOf(client.workItemHours(LOJA_PROJECT_ID, 'LOJA-31'))).totalHours).toBe(
      2.25,
    );
    expect((await answerOf(client.workItemHours(LOJA_PROJECT_ID, 'LOJA-32'))).entries).toEqual([]);
    await expect(answerOf(client.workItem(LOJA_PROJECT_ID, 'NADA-1'))).rejects.toMatchObject({
      status: 404,
    });

    const move = { from: 'ready to start', to: 'desenvolvimento' };
    expect(await answerOf(client.checkCardMove(LOJA_PROJECT_ID, 'LOJA-32', move))).toMatchObject({
      state: 'allowed',
    });
    expect(await answerOf(client.moveCard(LOJA_PROJECT_ID, 'LOJA-32', move))).toMatchObject({
      state: 'moved',
    });
    expect((await answerOf(client.workItem(LOJA_PROJECT_ID, 'LOJA-32'))).card.status).toBe(
      'desenvolvimento',
    );
    expect(
      await answerOf(client.moveCard(LOJA_PROJECT_ID, 'LOJA-32', { ...move, to: 'revisão' })),
    ).toMatchObject({ state: 'refused', needsFields: ['Notas de teste'] });
  });

  it('an entry deleted in the demo leaves the hours of the card, and deleting it again is refused', async () => {
    const client = createDemoClient({ paceMs: PACE_MS });
    const before = await answerOf(client.workItemHours(LOJA_PROJECT_ID, 'LOJA-31'));
    const first = before.entries[0];
    if (!first?.id) throw new Error('the demo card has no entry to delete');
    const checked = await answerOf(
      client.previewHoursDeletion(LOJA_PROJECT_ID, 'LOJA-31', first.id, { hoursCard: 'LOJA-31' }),
    );
    const sameEntry = { id: first.id, hours: first.hours, description: first.description };
    expect(checked.entry).toMatchObject(sameEntry);
    expect(
      await answerOf(
        client.deleteHoursEntry(LOJA_PROJECT_ID, 'LOJA-31', first.id, {
          previewId: checked.previewId,
        }),
      ),
    ).toMatchObject({ deleted: true, entry: sameEntry });
    const after = await answerOf(client.workItemHours(LOJA_PROJECT_ID, 'LOJA-31'));
    expect(after.entries.map((entry) => entry.id)).not.toContain(first.id);
    expect(after.totalHours).toBe(0.75);
    await expect(
      answerOf(
        client.previewHoursDeletion(LOJA_PROJECT_ID, 'LOJA-31', first.id, { hoursCard: 'LOJA-31' }),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('a card that is out of reach comes from the last collection, and the other project has no board', async () => {
    const client = createDemoClient({ paceMs: PACE_MS });
    expect(await answerOf(client.workItem(LOJA_PROJECT_ID, 'LOJA-19'))).toMatchObject({
      fromTheBoard: false,
    });
    expect(await answerOf(client.boardRules('other'))).toEqual({ available: false, rules: null });
    expect(await answerOf(client.workActions('other'))).toMatchObject({ declared: false });
  });

  it('the deliveries of the shop appear when measured, and the other project has none', async () => {
    const client = createDemoClient({ paceMs: PACE_MS });
    expect((await answerOf(client.deliveries(LOJA_PROJECT_ID))).snapshot).toBeNull();
    const measured = await answerOf(client.measureDeliveries(LOJA_PROJECT_ID));
    expect(measured.snapshot?.deliveries.length).toBeGreaterThan(2);
    expect(await answerOf(client.deliveries(LOJA_PROJECT_ID))).toEqual(measured);
    expect(await answerOf(client.deliveries('other'))).toMatchObject({ available: false });
    expect(await answerOf(client.measureDeliveries('other'))).toMatchObject({ available: false });
  });

  it('a loop of the shop is paused, resumed and given another mode', async () => {
    const client = createDemoClient({ paceMs: PACE_MS });
    expect(
      await answerOf(client.setLoopMode(LOJA_PROJECT_ID, 'epic-14', 'economic')),
    ).toMatchObject({
      mode: 'economic',
      limits: { devTotal: 1 },
    });
    const { loops } = await answerOf(client.loops(LOJA_PROJECT_ID));
    const paused = loops.find((loop) => loop.status === 'PAUSED');
    const resumed = await answerOf(client.resumeLoop(LOJA_PROJECT_ID, paused?.scope ?? ''));
    expect(resumed.status).toBe('RUNNING');
    const asked = await answerOf(client.pauseLoop(LOJA_PROJECT_ID, 'epic-15', 'Qual alçada?'));
    expect(asked).toMatchObject({ status: 'PAUSED', questions: [{ text: 'Qual alçada?' }] });
  });

  it('a project without the queue skill collects nothing', async () => {
    const client = createDemoClient({ paceMs: PACE_MS });
    const collection = client.refreshWork('project-estoque');
    await resolved(collection);
    expect(await collection).toEqual({ available: false, snapshot: null });
  });

  it('the setup check of the shop reports what is missing, with the keys by name only', async () => {
    const client = createDemoClient({ paceMs: PACE_MS });
    const check = client.checkSetup(LOJA_PROJECT_ID);
    const other = client.checkSetup('project-estoque');
    await resolved(Promise.all([check, other]));
    const { report } = await check;
    expect(report?.missingRequired.length).toBeGreaterThan(0);
    expect(report?.missingRequired.every((name) => name in report.fixes)).toBe(true);
    expect(report?.presentKeys.every((name) => /^[A-Z0-9_]+$/.test(name))).toBe(true);
    expect(await other).toEqual({ available: false, report: null });
  });

  it('starts with two accounts, the first in use with room in both windows', async () => {
    const { heard } = await playUntilItWaits();
    const state = heard.workspace();
    expect(accountsInOrder(state).map((account) => account.label)).toEqual(['', 'Pessoal']);
    expect(accountsInOrder(state).map((account) => account.identity?.plan)).toEqual([
      'team',
      'max',
    ]);
    const used = Object.fromEntries(
      limitsInEffect(state, 'default', new Date()).map((limit) => [
        limit.limitType,
        limit.utilization,
      ]),
    );
    expect(used).toMatchObject({ five_hour: 0.42, seven_day: 0.18 });
    expect(accountInUse(state, new Date())?.id).toBe('default');
  });

  it('a new account asks for the sign-in on the first check and has somebody in on the second', async () => {
    const { client, heard } = await playUntilItWaits();
    const addition = client.addAccount('Casa');
    await resolved(addition);
    const { account, loginCommand } = await addition;
    expect(loginCommand).toContain('CLAUDE_CONFIG_DIR=');
    const first = client.checkAccount(account.id);
    await resolved(first);
    expect((await first).account.identity).toBeNull();
    const second = client.checkAccount(account.id);
    await resolved(second);
    expect((await second).loginCommand).toBeNull();
    expect(heard.workspace().accounts[account.id]?.identity?.plan).toBe('pro');
  });

  it('the order follows what was asked, the last account on cannot be turned off, and the machine one stays', async () => {
    const { client, heard } = await playUntilItWaits();
    await resolved(client.orderAccounts(['account-pessoal', 'default']));
    expect(heard.workspace().accountOrder).toEqual(['account-pessoal', 'default']);
    await resolved(client.updateAccount('account-pessoal', { enabled: false }));
    const refusal = client.updateAccount('default', { enabled: false }).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(WHOLE_SCRIPT_MS);
    await expect(refusal).resolves.toMatchObject({ status: 400 });
    const kept = client.removeAccount('default').catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(WHOLE_SCRIPT_MS);
    await expect(kept).resolves.toMatchObject({ status: 400 });
    await resolved(client.removeAccount('account-pessoal'));
    expect(Object.keys(heard.workspace().accounts)).toEqual(['default']);
  });

  it('checking the sources of the shop publishes what asks for the person', async () => {
    const { client, heard } = await playUntilItWaits();
    const before = waitingCount(heard.workspace());
    const check = client.checkPendings(LOJA_PROJECT_ID);
    await resolved(check);
    const found = await check;
    expect(found.map((pending) => pending.kind)).toEqual([
      'open_threads',
      'review_requested',
      'card_to_move',
      'loop_paused',
    ]);
    expect(waitingCount(heard.workspace())).toBe(before + found.length);
    const other = client.checkPendings('project-estoque');
    await resolved(other);
    expect(await other).toEqual([]);
  });

  it('the alert test answers without emitting anything', async () => {
    const { client, heard } = await playUntilItWaits();
    const before = heard.types().length;
    await resolved(client.testAlert());
    expect(heard.types()).toHaveLength(before);
  });
});
