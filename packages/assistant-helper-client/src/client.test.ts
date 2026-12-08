import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AssistantHelper,
  commandTimeout,
  HelperCommandError,
  HelperConnectionError,
  HelperProtocolError,
  reconnectDelay,
} from './client.ts';
import { isRunning, socketPaths } from './launcher.ts';

interface Request {
  id: string;
  command: string;
  params: unknown;
}

type Answer = (request: Request) => unknown;

const QUIT_RESULT = { quitting: true };

class FakeHelperSockets {
  readonly folder = mkdtempSync(join(tmpdir(), 'helper-client-'));
  readonly requests: Request[] = [];
  readonly playbackBytes: Buffer[] = [];
  private control: Server | undefined;
  private playback: Server | undefined;
  private readonly peers = new Set<Socket>();

  constructor(private answer: Answer = () => undefined) {}

  async listen(): Promise<void> {
    this.control = await this.serve(socketPaths(this.folder).control, (peer) => {
      let buffered = '';
      peer.on('data', (chunk: Buffer) => {
        buffered += chunk.toString('utf8');
        let newline = buffered.indexOf('\n');
        while (newline >= 0) {
          const request = JSON.parse(buffered.slice(0, newline)) as Request;
          buffered = buffered.slice(newline + 1);
          this.requests.push(request);
          const reply = this.answer(request);
          if (reply !== undefined) peer.write(`${JSON.stringify(reply)}\n`);
          newline = buffered.indexOf('\n');
        }
      });
    });
    this.playback = await this.serve(socketPaths(this.folder).playback, (peer) => {
      peer.on('data', (chunk: Buffer) => this.playbackBytes.push(chunk));
    });
  }

  answerWith(answer: Answer): void {
    this.answer = answer;
  }

  send(line: string): void {
    for (const peer of this.peers) peer.write(line);
  }

  peerCount(): number {
    return this.peers.size;
  }

  dropConnections(): void {
    for (const peer of this.peers) peer.destroy();
    this.peers.clear();
  }

  async close(): Promise<void> {
    this.dropConnections();
    await Promise.all(
      [this.control, this.playback].map(
        (server) =>
          new Promise<void>((resolve) => {
            if (server === undefined) {
              resolve();
              return;
            }
            server.close(() => {
              resolve();
            });
          }),
      ),
    );
    rmSync(this.folder, { recursive: true, force: true });
  }

  private serve(path: string, onPeer: (peer: Socket) => void): Promise<Server> {
    const server = createServer((peer) => {
      this.peers.add(peer);
      peer.on('close', () => this.peers.delete(peer));
      peer.on('error', () => undefined);
      onPeer(peer);
    });
    return new Promise((resolve) =>
      server.listen(path, () => {
        resolve(server);
      }),
    );
  }
}

const opened: { sockets: FakeHelperSockets; client?: AssistantHelper }[] = [];

async function connected(answer?: Answer, options = {}) {
  const sockets = new FakeHelperSockets(answer);
  await sockets.listen();
  const warnings: string[] = [];
  const client = await AssistantHelper.attach(
    { dataDirectory: sockets.folder, pid: process.pid },
    {
      logger: { warn: (message) => warnings.push(message) },
      ...options,
    },
  );
  opened.push({ sockets, client });
  return { sockets, client, warnings };
}

afterEach(async () => {
  for (const { sockets, client } of opened.splice(0)) {
    client?.close();
    await sockets.close();
  }
});

describe('timing rules', () => {
  it('the commands that wait for the audio engine get at least twenty seconds', () => {
    expect(commandTimeout('capture.start', 5_000)).toBe(20_000);
    expect(commandTimeout('capture.start', 30_000)).toBe(30_000);
    expect(commandTimeout('helper.quit', 5_000)).toBe(5_000);
  });

  it('the reconnect delay doubles and stops at five seconds', () => {
    expect([0, 1, 2, 10].map((attempt) => reconnectDelay(250, attempt))).toEqual([
      250, 500, 1000, 5000,
    ]);
  });
});

describe('the helper client over its sockets', () => {
  it('sends a command as one line with its id and resolves with the checked result', async () => {
    const { client, sockets } = await connected((request) => ({
      id: request.id,
      ok: true,
      result: QUIT_RESULT,
    }));
    await expect(client.command('helper.quit')).resolves.toEqual(QUIT_RESULT);
    expect(sockets.requests).toEqual([{ id: 'c1', command: 'helper.quit', params: {} }]);
    expect(client.dataDirectory).toBe(sockets.folder);
    expect(client.pid).toBe(process.pid);
  });

  it('a failure answer becomes a command error with the code and the permission', async () => {
    const { client } = await connected((request) => ({
      id: request.id,
      ok: false,
      error: { code: 'permission.missing', message: 'no mic', permission: 'microphone' },
    }));
    const error = await client.command('helper.quit').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(HelperCommandError);
    expect(error).toMatchObject({ code: 'permission.missing', permission: 'microphone' });
  });

  it('a result outside the protocol is refused instead of handed on', async () => {
    const { client } = await connected((request) => ({
      id: request.id,
      ok: true,
      result: { quitting: 'soon' },
    }));
    await expect(client.command('helper.quit')).rejects.toBeInstanceOf(HelperProtocolError);
  });

  it('parameters outside the protocol never reach the helper', async () => {
    const { client, sockets } = await connected();
    await expect(
      client.command('permissions.status', { automationTargets: 'Finder' } as never),
    ).rejects.toBeInstanceOf(HelperProtocolError);
    expect(sockets.requests).toEqual([]);
  });

  it('a command with no answer fails after its timeout', async () => {
    const { client } = await connected(() => undefined, { commandTimeoutMs: 30 });
    await expect(client.command('helper.quit')).rejects.toThrow('helper.quit: no answer in 30 ms');
  });

  it('events reach their listeners until the listener is removed', async () => {
    const { client, sockets } = await connected();
    const seen: unknown[] = [];
    const reasons: string[] = [];
    const stop = client.on('capture.stopped', (data, uptimeNs) => seen.push([data, uptimeNs]));
    client.on('capture.stopped', (data) => reasons.push(data.reason));
    const line = (reason: string) =>
      `${JSON.stringify({ event: 'capture.stopped', uptimeNs: 7, data: { reason, heldByThisProcess: false } })}\n`;
    sockets.send(line('command'));
    await vi.waitFor(() => {
      expect(reasons).toEqual(['command']);
    });
    stop();
    sockets.send(line('sourceEnded'));
    await vi.waitFor(() => {
      expect(reasons).toEqual(['command', 'sourceEnded']);
    });
    expect(seen).toEqual([[{ reason: 'command', heldByThisProcess: false }, 7]]);
  });

  it('a line that is not JSON and an answer nobody waits for are logged and dropped', async () => {
    const { sockets, warnings } = await connected();
    sockets.send('not json\n');
    sockets.send(`${JSON.stringify({ id: 'c99', ok: true, result: QUIT_RESULT })}\n`);
    await vi.waitFor(() => {
      expect(warnings).toEqual([
        'helper line ignored: the line is not JSON',
        'helper answer without a waiting command: c99',
      ]);
    });
  });

  it('a lost connection fails the waiting command and reconnects to the same helper', async () => {
    const { client, sockets } = await connected(() => undefined, { reconnectDelayMs: 5 });
    const states: string[] = [];
    client.onConnectionChange((state) => states.push(state));
    const waiting = client.command('helper.quit').catch((caught: unknown) => caught);
    await vi.waitFor(() => {
      expect(sockets.requests).toHaveLength(1);
    });
    sockets.dropConnections();
    expect(await waiting).toBeInstanceOf(HelperConnectionError);
    await vi.waitFor(() => {
      expect(states).toEqual(['reconnecting', 'connected']);
    });
    sockets.answerWith((request) => ({ id: request.id, ok: true, result: QUIT_RESULT }));
    await expect(client.command('helper.quit')).resolves.toEqual(QUIT_RESULT);
  });

  it('gives up and reports disconnected when the helper does not come back', async () => {
    const { client, sockets } = await connected(() => undefined, {
      reconnectDelayMs: 1,
      reconnectAttempts: 2,
    });
    const states: string[] = [];
    client.onConnectionChange((state) => states.push(state));
    await sockets.close();
    await vi.waitFor(() => {
      expect(states).toEqual(['reconnecting', 'disconnected']);
    });
    await expect(client.command('helper.quit')).rejects.toBeInstanceOf(HelperConnectionError);
  });

  it('a closed client refuses commands and does not reconnect', async () => {
    const { client, sockets } = await connected();
    const states: string[] = [];
    client.onConnectionChange((state) => states.push(state));
    client.close();
    await vi.waitFor(() => {
      expect(sockets.peerCount()).toBe(0);
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(states).toEqual([]);
    await expect(client.command('helper.quit')).rejects.toThrow('not connected to the helper');
  });

  it('opens a playback stream that sends the header line and then the audio', async () => {
    const { client, sockets } = await connected();
    const stream = await client.openPlayback({ sampleRate: 24_000, speech: 'first' });
    await stream.write(Buffer.from([1, 2, 3]));
    await stream.end();
    await vi.waitFor(() => {
      expect(Buffer.concat(sockets.playbackBytes).length).toBeGreaterThan(3);
    });
    const sent = Buffer.concat(sockets.playbackBytes);
    expect(sent.subarray(sent.length - 3)).toEqual(Buffer.from([1, 2, 3]));
    expect(sent.toString('utf8')).toContain('first');
  });

  it('writing to a playback stream whose socket is gone fails', async () => {
    const { client } = await connected();
    const stream = await client.openPlayback();
    stream.socket.destroy();
    await expect(stream.write(Buffer.from([1]))).rejects.toThrow();
  });

  it('a socket that does not exist is a connection error', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'helper-client-missing-'));
    await expect(
      AssistantHelper.attach({ dataDirectory: folder, pid: process.pid }),
    ).rejects.toBeInstanceOf(HelperConnectionError);
    rmSync(folder, { recursive: true, force: true });
  });

  it('warns about a line longer than the limit and keeps reading', async () => {
    const { sockets, warnings } = await connected();
    sockets.send(`${'x'.repeat(1024 * 1024 + 1)}\n`);
    sockets.send('not json\n');
    await vi.waitFor(() => {
      expect(warnings).toEqual([
        'the helper sent a line longer than 1 MiB',
        'helper line ignored: the line is not JSON',
      ]);
    });
  });
});

const FAKE_HELPER = `#!${process.execPath}
const net = require('node:net');
const path = require('node:path');
const folder = process.argv[process.argv.indexOf('--data-dir') + 1];
const fs = require('node:fs');
const serve = (name, onPeer) => {
  fs.rmSync(path.join(folder, name), { force: true });
  net.createServer(onPeer).listen(path.join(folder, name));
};
serve('control.sock', (peer) => {
  let buffered = '';
  peer.on('data', (chunk) => {
    buffered += chunk;
    for (let newline = buffered.indexOf('\\n'); newline >= 0; newline = buffered.indexOf('\\n')) {
      const request = JSON.parse(buffered.slice(0, newline));
      buffered = buffered.slice(newline + 1);
      if (request.command === 'helper.quit') {
        peer.write(JSON.stringify({ id: request.id, ok: true, result: { quitting: true } }) + '\\n', () => process.exit(0));
      }
    }
  });
});
serve('capture.sock', (peer) => peer.end('pcm'));
serve('playback.sock', () => undefined);
`;

const HELPER_OPENING_ITS_SOCKETS_LATE = FAKE_HELPER.replace(
  "serve('control.sock'",
  "setTimeout(() => {\nserve('control.sock'",
).replace(
  "serve('playback.sock', () => undefined);",
  "serve('playback.sock', () => undefined);\n}, 300);",
);

describe('the helper client with a launched helper', () => {
  it('starts the helper, reads its capture, and stops it with helper.quit', async () => {
    const work = mkdtempSync(join(tmpdir(), 'helper-client-launch-'));
    const binary = join(work, 'fake-helper.cjs');
    writeFileSync(binary, FAKE_HELPER);
    chmodSync(binary, 0o755);
    const client = await AssistantHelper.start({
      mode: 'child',
      binary,
      dataDirectory: join(work, 'data'),
    });
    const capture = client.openCapture();
    const received = await new Promise<string>((resolve) => {
      let text = '';
      capture.on('data', (chunk: Buffer) => (text += chunk.toString('utf8')));
      capture.on('end', () => {
        resolve(text);
      });
    });
    expect(received).toBe('pcm');
    const pid = client.pid;
    await client.stop();
    expect(isRunning(pid)).toBe(false);
    rmSync(work, { recursive: true, force: true });
  });

  it('a launch that returns on a socket left by an earlier helper connects once the new helper listens', async () => {
    const work = mkdtempSync(join(tmpdir(), 'helper-client-leftover-'));
    const binary = join(work, 'late-helper.cjs');
    writeFileSync(binary, HELPER_OPENING_ITS_SOCKETS_LATE);
    chmodSync(binary, 0o755);
    const dataDirectory = join(work, 'data');
    mkdirSync(dataDirectory);
    writeFileSync(socketPaths(dataDirectory).playback, '');
    const client = await AssistantHelper.start(
      { mode: 'child', binary, dataDirectory },
      { reconnectDelayMs: 20 },
    );
    const pid = client.pid;
    await client.stop();
    expect(isRunning(pid)).toBe(false);
    rmSync(work, { recursive: true, force: true });
  });

  it('launches the helper again when it died and the connection dropped', async () => {
    const work = mkdtempSync(join(tmpdir(), 'helper-client-relaunch-'));
    const binary = join(work, 'fake-helper.cjs');
    writeFileSync(binary, FAKE_HELPER);
    chmodSync(binary, 0o755);
    const dataDirectory = join(work, 'data');
    const client = await AssistantHelper.start(
      { mode: 'child', binary, dataDirectory },
      { reconnectDelayMs: 5 },
    );
    const states: string[] = [];
    client.onConnectionChange((state) => states.push(state));
    const first = client.pid;
    rmSync(socketPaths(dataDirectory).playback, { force: true });
    process.kill(first, 'SIGKILL');
    await vi.waitFor(
      () => {
        expect(states).toEqual(['reconnecting', 'connected']);
      },
      {
        timeout: 5_000,
      },
    );
    expect(client.pid).not.toBe(first);
    await client.stop();
    rmSync(work, { recursive: true, force: true });
  });
});
