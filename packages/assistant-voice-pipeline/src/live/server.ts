import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { livePage } from './page.ts';

export interface LevelsServer {
  url: string;
  push: (levels: { input: number; output: number }) => void;
  close: () => Promise<void>;
}

export async function startLevelsServer(name: string, token: string): Promise<LevelsServer> {
  const streams = new Set<ServerResponse>();
  const page = livePage(name);
  const server = createServer((request, response) => {
    const path = (request.url ?? '/').split('?')[0];
    if (path === '/') {
      response.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
      });
      response.end(page);
      return;
    }
    if (path === '/levels' && request.headers.authorization === `Bearer ${token}`) {
      response.writeHead(200, {
        'content-type': 'application/x-ndjson',
        'cache-control': 'no-store',
      });
      streams.add(response);
      request.on('close', () => streams.delete(response));
      return;
    }
    response.writeHead(path === '/levels' ? 401 : 404);
    response.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${String(port)}/?surface=widget`,
    push: (levels) => {
      const line = `${JSON.stringify(levels)}\n`;
      for (const stream of streams) stream.write(line);
    },
    close: () =>
      new Promise<void>((resolve) => {
        for (const stream of streams) stream.end();
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
}
