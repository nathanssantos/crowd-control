import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emptyWorkspace, type WorkspaceState } from '@crowd-control/core';
import { PROTOCOL_VERSION, SESSION_COOKIE } from '@crowd-control/protocol';
import { WebSocketServer, type WebSocket } from 'ws';

export const TOKEN = 'a-token-long-enough-for-the-service-0123456789';

export interface FakeService {
  port: number;
  folder: string;
  sockets: WebSocket[];
  socketQueries: string[];
  workspace: WorkspaceState;
  infoBody: unknown;
  posted: { path: string; body: unknown }[];
  answers: Record<string, unknown>;
  close: () => Promise<void>;
}

function answerToGet(state: FakeService, path: string): unknown {
  if (path === '/api/info') return state.infoBody;
  if (path === '/api/workspace') return state.workspace;
  return state.answers[path] ?? null;
}

export async function startFakeService(): Promise<FakeService> {
  const folder = mkdtempSync(join(tmpdir(), 'crowd-control-extension-'));
  const sockets: WebSocket[] = [];
  const socketQueries: string[] = [];
  const server: Server = createServer();
  const events = new WebSocketServer({ noServer: true });
  const state: FakeService = {
    port: 0,
    folder,
    sockets,
    socketQueries,
    workspace: { ...emptyWorkspace(), lastEventId: 7 },
    infoBody: { protocolVersion: PROTOCOL_VERSION, lastEventId: 7, webBuildId: null },
    posted: [],
    answers: {},
    close: async () => {
      for (const socket of sockets) socket.terminate();
      events.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    },
  };

  server.on('request', (request: IncomingMessage, response: ServerResponse) => {
    const refusal = refusalOf(request, state.port, false);
    if (refusal !== null) {
      response.writeHead(refusal).end();
      return;
    }
    const path = (request.url ?? '').split('?')[0] ?? '';
    if (request.method === 'POST') {
      let text = '';
      request.on('data', (chunk: Buffer) => (text += chunk.toString()));
      request.on('end', () => {
        state.posted.push({ path, body: text === '' ? null : (JSON.parse(text) as unknown) });
        const answer = state.answers[path];
        if (answer !== undefined) {
          response
            .writeHead(200, { 'content-type': 'application/json' })
            .end(JSON.stringify(answer));
          return;
        }
        response.writeHead(path.endsWith('/nowhere') ? 404 : 204).end();
      });
      return;
    }
    const body = answerToGet(state, path);
    if (body === null) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  });

  server.on('upgrade', (request, socket, head) => {
    const refusal = refusalOf(request, state.port, true);
    const url = new URL(request.url ?? '', 'http://placeholder');
    if (refusal !== null || url.pathname !== '/api/events') {
      socket.end(`HTTP/1.1 ${String(refusal ?? 404)} Refused\r\n\r\n`);
      return;
    }
    socketQueries.push(url.search);
    events.handleUpgrade(request, socket, head, (client) => {
      sockets.push(client);
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  state.port = (server.address() as AddressInfo).port;
  return state;
}

function refusalOf(request: IncomingMessage, port: number, isSocket: boolean): number | null {
  if (request.headers.host !== `127.0.0.1:${String(port)}`) return 403;
  if (request.headers.cookie !== `${SESSION_COOKIE}=${TOKEN}`) return 401;
  const needsOrigin = isSocket || request.method !== 'GET';
  if (needsOrigin && request.headers.origin !== `http://127.0.0.1:${String(port)}`) return 403;
  return null;
}

export function announce(folder: string, record: { pid: number; port: number }): void {
  writeFileSync(
    join(folder, 'service.json'),
    `${JSON.stringify({ ...record, startedAt: '2026-11-27T12:00:00.000Z' })}\n`,
  );
  writeFileSync(join(folder, 'token'), `${TOKEN}\n`);
}
