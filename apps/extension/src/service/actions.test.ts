import { PROTOCOL_VERSION } from '@crowd-control/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { type FakeService, startFakeService, TOKEN } from '../testing/fake-service.ts';
import { addressWhenConnected, serviceActions } from './actions.ts';
import { postToService } from './service-client.ts';

const services: FakeService[] = [];

const ledgerFixture = {
  schemaVersion: 1,
  scope: 'epic-9',
  title: 'Supplier form',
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

afterEach(async () => {
  for (const service of services.splice(0)) await service.close();
});

describe('what the extension asks the service to change', () => {
  it('dictates for a session, shows the window, opens the conversation and claims and finishes a command', async () => {
    const fake = await startFakeService();
    services.push(fake);
    fake.answers['/api/assistant/open-in-claude-code'] = { terminalId: 't1', sessionId: 's1' };
    const actions = serviceActions({ port: fake.port, token: TOKEN }, fetch);
    await actions.dictate('s1', 'tap');
    await actions.showAssistantWindow(true);
    await actions.windowAssistant({
      folders: ['/dev/oficina'],
      windowId: 'w1',
      sessionId: 'session-oficina',
    });
    await actions.placeWindowFace('/dev/garagem');
    expect(await actions.openInClaudeCode()).toEqual({ terminalId: 't1', sessionId: 's1' });
    expect(await actions.claimCommand('c 1', 'w1')).toBe(true);
    fake.answers['/api/assistant/commands/c2/claim'] = { refused: true };
    expect(await actions.claimCommand('c2', 'w1')).toBe(false);
    await actions.finishCommand('c 1', { windowId: 'w1', ok: true, message: null });
    expect(fake.posted).toEqual([
      { path: '/api/assistant/dictate', body: { sessionId: 's1', action: 'tap' } },
      { path: '/api/assistant/window', body: { visible: true } },
      {
        path: '/api/assistant/window-assistant',
        body: { folders: ['/dev/oficina'], windowId: 'w1', sessionId: 'session-oficina' },
      },
      { path: '/api/assistant/window-face', body: { folder: '/dev/garagem' } },
      { path: '/api/assistant/open-in-claude-code', body: null },
      { path: '/api/assistant/commands/c%201/claim', body: { windowId: 'w1' } },
      { path: '/api/assistant/commands/c2/claim', body: { windowId: 'w1' } },
      {
        path: '/api/assistant/commands/c%201/result',
        body: { windowId: 'w1', ok: true, message: null },
      },
    ]);
  });

  it('talks to the assistant, mutes it, silences it, changes it and reads and restores its persona', async () => {
    const fake = await startFakeService();
    services.push(fake);
    const persona = {
      path: '/data/assistant/persona.md',
      honesty: 90,
      humor: 75,
      loadedAt: '2026-11-28T12:00:00.000Z',
      problem: null,
      identity: {},
    };
    fake.answers['/api/assistant/persona'] = persona;
    fake.answers['/api/assistant/persona/restore'] = { path: persona.path, backup: '/data/b.md' };
    const actions = serviceActions({ port: fake.port, token: TOKEN }, fetch);
    await actions.assistantTalk('tap');
    await actions.assistantStop();
    await actions.setAssistant({ wakeByVoice: true });
    expect(await actions.assistantPersona()).toEqual(persona);
    expect(await actions.restoreAssistantPersona()).toEqual({
      path: persona.path,
      backup: '/data/b.md',
    });
    expect(fake.posted).toEqual([
      { path: '/api/assistant/talk', body: { action: 'tap' } },
      { path: '/api/assistant/stop', body: {} },
      { path: '/api/settings', body: { assistant: { wakeByVoice: true } } },
      { path: '/api/assistant/persona/restore', body: null },
    ]);
  });

  it('dismisses and restores by key, switches the alerts and turns a feature off, with the cookie and the origin', async () => {
    const fake = await startFakeService();
    services.push(fake);
    const actions = serviceActions({ port: fake.port, token: TOKEN }, fetch);
    await actions.dismiss('p-shop:pr-12');
    await actions.restore('p-shop:pr-12');
    await actions.setAlerts(false);
    await actions.setFeature('loops', false);
    expect(fake.posted).toEqual([
      { path: '/api/waiting/dismiss', body: { key: 'p-shop:pr-12' } },
      { path: '/api/waiting/restore', body: { key: 'p-shop:pr-12' } },
      { path: '/api/settings', body: { alertsEnabled: false } },
      { path: '/api/settings', body: { features: { loops: false } } },
    ]);
  });

  it('registers folders, orders and switches accounts, and reports a change of account', async () => {
    const fake = await startFakeService();
    services.push(fake);
    const actions = serviceActions({ port: fake.port, token: TOKEN }, fetch);
    await actions.registerProject('/work/caixa', 'caixa');
    await actions.orderAccounts(['work', 'default']);
    await actions.setAccountEnabled('a b', false);
    await actions.setSwitching({ automatic: false, sessionThreshold: 0.9 });
    await actions.reportAccountChange('t 1', {
      fromAccountId: 'work',
      toAccountId: 'default',
      reason: 'limit_reached',
    });
    expect(fake.posted).toEqual([
      { path: '/api/projects', body: { path: '/work/caixa', name: 'caixa' } },
      { path: '/api/accounts/order', body: { accountIds: ['work', 'default'] } },
      { path: '/api/accounts/a%20b', body: { enabled: false } },
      {
        path: '/api/settings',
        body: { accountSwitching: { automatic: false, sessionThreshold: 0.9 } },
      },
      {
        path: '/api/terminal-sessions/t%201/account-changed',
        body: { fromAccountId: 'work', toAccountId: 'default', reason: 'limit_reached' },
      },
    ]);
  });

  it('reads loops, a ledger, the setup check and a terminal opening, and reports the close', async () => {
    const fake = await startFakeService();
    services.push(fake);
    const listing = { available: true, loops: [], unreadable: [] };
    const report = { available: false, report: null };
    const opening = { terminalId: 't-1', command: 'claude', directory: '/home/login' };
    fake.answers['/api/projects/p%201/loops'] = listing;
    fake.answers['/api/projects/p1/loops/epic%2F9'] = { ledger: ledgerFixture };
    fake.answers['/api/projects/p1/setup-check'] = report;
    fake.answers['/api/terminals/t-1'] = opening;
    const actions = serviceActions({ port: fake.port, token: TOKEN }, fetch);
    expect(await actions.loops('p 1')).toEqual(listing);
    expect((await actions.ledger('p1', 'epic/9')).scope).toBe('epic-9');
    expect(await actions.checkSetup('p1')).toEqual(report);
    expect(await actions.terminalOpening('t-1')).toEqual(opening);
    await actions.terminalClosed('t-1', { end: 'exited', exitCode: 0 });
    expect(fake.posted.map((each) => each.path)).toEqual([
      '/api/projects/p1/setup-check',
      '/api/terminals/t-1/closed',
    ]);
    expect(fake.posted[1]?.body).toEqual({ end: 'exited', exitCode: 0 });
    await expect(actions.terminalOpening('unknown')).rejects.toThrow('the service answered 404');
  });

  it('fails loudly when the service refuses', async () => {
    const fake = await startFakeService();
    services.push(fake);
    await expect(
      postToService({
        address: { port: fake.port, token: TOKEN },
        path: '/nowhere',
        body: {},
        fetcher: fetch,
      }),
    ).rejects.toThrow('the service answered 404');
    await expect(
      serviceActions({ port: fake.port, token: 'wrong' }, fetch).dismiss('k'),
    ).rejects.toThrow('the service answered 401');
  });
});

describe('the address to send a change to', () => {
  it('exists only while connected', () => {
    const service = {
      folder: '/data',
      record: { pid: 1, port: 4341, startedAt: '2026-11-27T12:00:00.000Z' },
      address: { port: 4341, token: TOKEN },
      info: { protocolVersion: PROTOCOL_VERSION, lastEventId: 0 },
    };
    expect(addressWhenConnected({ kind: 'connected', service })).toEqual(service.address);
    expect(
      addressWhenConnected({ kind: 'reconnecting', service, message: 'x', retryAt: new Date() }),
    ).toBeNull();
    expect(addressWhenConnected({ kind: 'searching', folder: '/data' })).toBeNull();
  });
});
