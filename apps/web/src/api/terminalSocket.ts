import {
  type TerminalClientMessage,
  terminalServerMessageSchema,
  terminalSocketPath,
  type TerminalSize,
} from '@crowd-control/protocol';
import type { TerminalConnection, TerminalHandlers } from './client.ts';

export function openTerminalSocket(
  terminalId: string,
  size: TerminalSize,
  handlers: TerminalHandlers,
): TerminalConnection {
  const scheme = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const query = new URLSearchParams({
    columns: String(size.columns),
    rows: String(size.rows),
  }).toString();
  const socket = new WebSocket(
    `${scheme}//${window.location.host}${terminalSocketPath(terminalId)}?${query}`,
  );
  const send = (message: TerminalClientMessage) => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  };
  socket.addEventListener('close', handlers.onClose);
  socket.addEventListener('message', (frame: MessageEvent<unknown>) => {
    if (typeof frame.data !== 'string') return;
    const message = terminalServerMessageSchema.safeParse(parsedOrNull(frame.data));
    if (message.success) handlers.onMessage(message.data);
  });
  return {
    input: (data) => {
      send({ type: 'input', data });
    },
    resize: (next) => {
      send({ type: 'resize', size: next });
    },
    close: () => {
      socket.close();
    },
  };
}

function parsedOrNull(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
