import { PROTOCOL_VERSION } from '@crowd-control/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { type FakeService, startFakeService, TOKEN } from '../testing/fake-service.ts';
import { addressWhenConnected, serviceActions } from './actions.ts';
import { postToService } from './service-client.ts';

const services: FakeService[] = [];

afterEach(async () => {
  for (const service of services.splice(0)) await service.close();
});

describe('what the extension asks the service to change', () => {
  it('dismisses and restores by key, and switches the alerts, with the cookie and the origin', async () => {
    const fake = await startFakeService();
    services.push(fake);
    const actions = serviceActions({ port: fake.port, token: TOKEN }, fetch);
    await actions.dismiss('p-shop:pr-12');
    await actions.restore('p-shop:pr-12');
    await actions.setAlerts(false);
    expect(fake.posted).toEqual([
      { path: '/api/waiting/dismiss', body: { key: 'p-shop:pr-12' } },
      { path: '/api/waiting/restore', body: { key: 'p-shop:pr-12' } },
      { path: '/api/settings', body: { alertsEnabled: false } },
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

  it('fails loudly when the service refuses', async () => {
    const fake = await startFakeService();
    services.push(fake);
    await expect(
      postToService({ port: fake.port, token: TOKEN }, '/nowhere', {}, fetch),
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
