import {
  ASSISTANT_LEVELS_SOCKET_PATH,
  ASSISTANT_ROUTE,
  type ErrorResponse,
  muteBodySchema,
  simulateBodySchema,
  talkBodySchema,
} from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import type { AssistantHost } from './assistant-host.ts';

const SOCKET_OPEN = 1;

const REFUSALS = {
  muted: 'The assistant is muted. Unmute it to talk.',
  unavailable: 'The assistant is not available on this machine yet.',
} as const;

export function registerAssistantRoutes(server: FastifyInstance, assistant: AssistantHost): void {
  server.get(ASSISTANT_ROUTE, () => assistant.snapshot());

  server.post(`${ASSISTANT_ROUTE}/talk`, async (request, reply) => {
    const outcome = assistant.talk(talkBodySchema.parse(request.body).action);
    if (outcome === 'accepted') return reply.code(204).send();
    const body: ErrorResponse = { error: outcome, message: REFUSALS[outcome] };
    return reply.code(409).send(body);
  });

  server.post(`${ASSISTANT_ROUTE}/mute`, (request) => ({
    status: assistant.setMuted(muteBodySchema.parse(request.body).muted),
  }));

  server.post(`${ASSISTANT_ROUTE}/stop`, async (_request, reply) => {
    assistant.stopSpeaking();
    return reply.code(204).send();
  });

  server.get(`${ASSISTANT_ROUTE}/persona`, () => assistant.persona());

  server.post(`${ASSISTANT_ROUTE}/persona/restore`, () => assistant.restorePersona());

  const { simulate } = assistant;
  if (simulate !== null) {
    server.post(`${ASSISTANT_ROUTE}/simulate`, (request) =>
      simulate(simulateBodySchema.parse(request.body)),
    );
  }

  server.get(ASSISTANT_LEVELS_SOCKET_PATH, { websocket: true }, (socket) => {
    const unsubscribe = assistant.levels.subscribe((frame) => {
      if (socket.readyState === SOCKET_OPEN) socket.send(JSON.stringify(frame));
    });
    socket.on('close', unsubscribe);
    socket.on('error', unsubscribe);
  });
}
