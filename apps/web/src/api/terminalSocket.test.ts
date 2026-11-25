import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TerminalHandlers } from './client.ts';
import { openTerminalSocket } from './terminalSocket.ts';

class FakeSocket extends EventTarget {
  static readonly OPEN = 1;
  static opened: FakeSocket[] = [];
  readonly url: string;
  readyState = 0;
  sent: string[] = [];
  closed = false;

  constructor(url: string) {
    super();
    this.url = url;
    FakeSocket.opened.push(this);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.closed = true;
  }

  receive(data: unknown) {
    this.dispatchEvent(new MessageEvent('message', { data }));
  }
}

function connected(): {
  socket: FakeSocket;
  handlers: { [Name in keyof TerminalHandlers]: ReturnType<typeof vi.fn<TerminalHandlers[Name]>> };
  connection: ReturnType<typeof openTerminalSocket>;
} {
  const handlers = {
    onMessage: vi.fn<TerminalHandlers['onMessage']>(),
    onClose: vi.fn<TerminalHandlers['onClose']>(),
  };
  const connection = openTerminalSocket('t 1', { columns: 80, rows: 24 }, handlers);
  const [socket] = FakeSocket.opened;
  if (!socket) throw new Error('no socket was opened');
  return { socket, handlers, connection };
}

describe('the socket of a terminal', () => {
  beforeEach(() => {
    FakeSocket.opened = [];
    vi.stubGlobal('WebSocket', FakeSocket);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens on the same host, with the id and the size of the screen', () => {
    const { socket } = connected();
    expect(socket.url).toBe(
      `ws://${window.location.host}/api/terminals/t%201/socket?columns=80&rows=24`,
    );
  });

  it('what is typed before the connection opens is not sent anywhere', () => {
    const { socket, connection } = connected();
    connection.input('too soon');
    expect(socket.sent).toEqual([]);
    socket.readyState = FakeSocket.OPEN;
    connection.input('now');
    connection.resize({ columns: 100, rows: 30 });
    expect(socket.sent.map((message) => JSON.parse(message) as unknown)).toEqual([
      { type: 'input', data: 'now' },
      { type: 'resize', size: { columns: 100, rows: 30 } },
    ]);
  });

  it('only a message of the protocol reaches the screen', () => {
    const { socket, handlers } = connected();
    socket.receive('not json');
    socket.receive(JSON.stringify({ type: 'output' }));
    socket.receive(new ArrayBuffer(2));
    socket.receive(JSON.stringify({ type: 'output', data: 'hello' }));
    socket.receive(JSON.stringify({ type: 'exit', exitCode: 0 }));
    expect(handlers.onMessage.mock.calls.map(([message]) => message)).toEqual([
      { type: 'output', data: 'hello' },
      { type: 'exit', exitCode: 0 },
    ]);
  });

  it('closing is told, and closes the socket', () => {
    const { socket, handlers, connection } = connected();
    connection.close();
    expect(socket.closed).toBe(true);
    socket.dispatchEvent(new Event('close'));
    expect(handlers.onClose).toHaveBeenCalledTimes(1);
  });
});
