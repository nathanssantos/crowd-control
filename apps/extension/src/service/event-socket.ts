import WebSocket from 'ws';

export interface EventSocketHandlers {
  onOpen: () => void;
  onMessage: (text: string) => void;
  onClose: (reason: string) => void;
}

export interface EventSocket {
  close: () => void;
}

export interface EventSocketRequest {
  url: string;
  headers: Record<string, string>;
  handlers: EventSocketHandlers;
}

export type OpenEventSocket = (request: EventSocketRequest) => EventSocket;

export const openWebSocket: OpenEventSocket = ({ url, headers, handlers }) => {
  const { origin, ...rest } = headers;
  const socket = new WebSocket(url, { headers: rest, ...(origin ? { origin } : {}) });
  socket.binaryType = 'nodebuffer';
  let closed = false;
  const closeOnce = (reason: string) => {
    if (closed) return;
    closed = true;
    handlers.onClose(reason);
  };
  socket.on('open', handlers.onOpen);
  socket.on('message', (data: Buffer) => {
    handlers.onMessage(data.toString('utf8'));
  });
  socket.on('unexpected-response', (_request, response) => {
    closeOnce(`the service answered ${String(response.statusCode)}`);
    socket.terminate();
  });
  socket.on('error', (error) => {
    closeOnce(error.message);
  });
  socket.on('close', (code) => {
    closeOnce(`closed with ${String(code)}`);
  });
  return {
    close: () => {
      closed = true;
      socket.terminate();
    },
  };
};
