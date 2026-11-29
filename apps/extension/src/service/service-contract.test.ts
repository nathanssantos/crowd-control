import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { rmSync, writeFileSync } from 'node:fs';
import { PROTOCOL_VERSION } from '@crowd-control/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { announce, type FakeService, startFakeService, TOKEN } from '../testing/fake-service.ts';
import { openWebSocket } from './event-socket.ts';
import { locateService, processIsAlive } from './locate.ts';
import {
  askInfo,
  eventsSocketUrl,
  fetchWorkspace,
  messageOf,
  serviceHeaders,
} from './service-client.ts';

const services: FakeService[] = [];

afterEach(async () => {
  for (const service of services.splice(0)) await service.close();
});

async function service(): Promise<FakeService> {
  const started = await startFakeService();
  services.push(started);
  return started;
}

const locating = { isAlive: () => true, fetcher: fetch };

describe('finding the service by its folder', () => {
  it('trusts a live process that answers /api/info with the token', async () => {
    const fake = await service();
    announce(fake.folder, { pid: process.pid, port: fake.port });
    const location = await locateService(fake.folder, locating);
    expect(location).toMatchObject({
      kind: 'found',
      service: {
        folder: fake.folder,
        address: { port: fake.port, token: TOKEN },
        info: { protocolVersion: PROTOCOL_VERSION, lastEventId: 7 },
      },
    });
  });

  it('has nothing to trust without service.json', async () => {
    const fake = await service();
    expect(await locateService(fake.folder, locating)).toEqual({
      kind: 'absent',
      reason: { kind: 'no_record' },
    });
  });

  it('does not trust a record whose process is gone', async () => {
    const fake = await service();
    announce(fake.folder, { pid: 999_999, port: fake.port });
    expect(await locateService(fake.folder, { ...locating, isAlive: () => false })).toEqual({
      kind: 'absent',
      reason: { kind: 'process_gone', pid: 999_999 },
    });
  });

  it('does not trust a service without the token file', async () => {
    const fake = await service();
    announce(fake.folder, { pid: process.pid, port: fake.port });
    rmSync(`${fake.folder}/token`);
    expect(await locateService(fake.folder, locating)).toEqual({
      kind: 'absent',
      reason: { kind: 'no_token' },
    });
  });

  it('does not trust a service that refuses the token of this folder', async () => {
    const fake = await service();
    announce(fake.folder, { pid: process.pid, port: fake.port });
    const answer = await askInfo({ port: fake.port, token: 'another-token' }, fetch);
    expect(answer).toEqual({ kind: 'refused', status: 401 });
    writeFileSync(`${fake.folder}/token`, 'another-token\n');
    expect(await locateService(fake.folder, locating)).toEqual({
      kind: 'absent',
      reason: { kind: 'refused', port: fake.port, status: 401 },
    });
  });

  it('does not trust an address that answers something else', async () => {
    const fake = await service();
    announce(fake.folder, { pid: process.pid, port: fake.port });
    fake.infoBody = { hello: 'world' };
    expect(await locateService(fake.folder, locating)).toEqual({
      kind: 'absent',
      reason: { kind: 'not_the_service', port: fake.port },
    });
  });

  it('does not use a service that speaks another protocol version', async () => {
    const fake = await service();
    announce(fake.folder, { pid: process.pid, port: fake.port });
    fake.infoBody = { protocolVersion: 99, lastEventId: 0 };
    expect(await locateService(fake.folder, locating)).toEqual({
      kind: 'absent',
      reason: { kind: 'incompatible', port: fake.port, protocolVersion: 99 },
    });
  });

  it('says when nothing listens on the announced port', async () => {
    const fake = await service();
    announce(fake.folder, { pid: process.pid, port: fake.port });
    await fake.close();
    services.splice(services.indexOf(fake), 1);
    const location = await locateService(fake.folder, locating);
    expect(location).toMatchObject({
      kind: 'absent',
      reason: { kind: 'not_answering', port: fake.port },
    });
  });
});

describe('asking a port whether it is the service', () => {
  it('reads a body that is not JSON as something else answering', async () => {
    const answer = await askInfo({ port: 1, token: TOKEN }, () =>
      Promise.resolve(new Response('<html>', { status: 200 })),
    );
    expect(answer).toEqual({ kind: 'not_the_service' });
  });

  it('keeps the reason of a failure, Error or not', async () => {
    const answer = await askInfo({ port: 1, token: TOKEN }, () =>
      Promise.reject(new Error('socket hang up')),
    );
    expect(answer).toEqual({ kind: 'unreachable', message: 'socket hang up' });
    expect(messageOf('a plain reason')).toBe('a plain reason');
  });
});

describe('reading the state of the service', () => {
  it('reads the workspace with the cookie of the token', async () => {
    const fake = await service();
    const workspace = await fetchWorkspace({ port: fake.port, token: TOKEN }, fetch);
    expect(workspace.lastEventId).toBe(7);
  });

  it('fails loudly when the service refuses the workspace', async () => {
    const fake = await service();
    await expect(fetchWorkspace({ port: fake.port, token: 'wrong' }, fetch)).rejects.toThrow(
      'the service answered 401',
    );
  });
});

describe('the events socket', () => {
  it('opens with the cookie and the origin, delivers messages and reports the close', async () => {
    const fake = await service();
    const received: string[] = [];
    const closed: string[] = [];
    let opened = false;
    openWebSocket({
      url: eventsSocketUrl(fake.port, 7),
      headers: serviceHeaders({ port: fake.port, token: TOKEN }),
      handlers: {
        onOpen: () => {
          opened = true;
        },
        onMessage: (text) => received.push(text),
        onClose: (reason) => closed.push(reason),
      },
    });
    await expect.poll(() => fake.sockets.length).toBe(1);
    await expect.poll(() => opened).toBe(true);
    expect(fake.socketQueries).toEqual(['?after=7']);
    fake.sockets[0]?.send('{"id":8}');
    await expect.poll(() => received).toEqual(['{"id":8}']);
    fake.sockets[0]?.close();
    await expect.poll(() => closed).toEqual(['closed with 1005']);
  });

  it('reports a refused upgrade once', async () => {
    const fake = await service();
    const closed: string[] = [];
    openWebSocket({
      url: eventsSocketUrl(fake.port, 0),
      headers: { cookie: 'crowd_control_session=wrong' },
      handlers: {
        onOpen: () => undefined,
        onMessage: () => undefined,
        onClose: (reason) => closed.push(reason),
      },
    });
    await expect.poll(() => closed).toEqual(['the service answered 401']);
  });

  it('reports a port where nothing listens', async () => {
    const fake = await service();
    await fake.close();
    services.splice(services.indexOf(fake), 1);
    const closed: string[] = [];
    openWebSocket({
      url: eventsSocketUrl(fake.port, 0),
      headers: serviceHeaders({ port: fake.port, token: TOKEN }),
      handlers: {
        onOpen: () => undefined,
        onMessage: () => undefined,
        onClose: (reason) => closed.push(reason),
      },
    });
    await expect.poll(() => closed.length).toBe(1);
    expect(closed[0]).toContain('ECONNREFUSED');
  });

  it('stays quiet when the extension itself closes it', async () => {
    const fake = await service();
    const closed: string[] = [];
    const socket = openWebSocket({
      url: eventsSocketUrl(fake.port, 0),
      headers: serviceHeaders({ port: fake.port, token: TOKEN }),
      handlers: {
        onOpen: () => undefined,
        onMessage: () => undefined,
        onClose: (reason) => closed.push(reason),
      },
    });
    await expect.poll(() => fake.sockets.length).toBe(1);
    socket.close();
    await expect.poll(() => fake.sockets[0]?.readyState).toBe(WebSocket.CLOSED);
    expect(closed).toEqual([]);
  });
});

describe('whether a process is alive', () => {
  it('sees this process, and not one that already exited', async () => {
    expect(processIsAlive(process.pid)).toBe(true);
    const child = spawn(process.execPath, ['-e', '0']);
    await once(child, 'exit');
    expect(processIsAlive(child.pid ?? 0)).toBe(false);
  });

  it('counts a process of another user as alive', () => {
    expect(processIsAlive(1)).toBe(true);
  });
});
