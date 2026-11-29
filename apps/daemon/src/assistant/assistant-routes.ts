import {
  ASSISTANT_ANNOUNCE_ROUTE,
  ASSISTANT_IDENTITY_ROUTE,
  ASSISTANT_OF_WINDOW_ROUTE,
  ASSISTANTS_ROUTE,
  ASSISTANT_DICTATE_ROUTE,
  ASSISTANT_LEVELS_SOCKET_PATH,
  ASSISTANT_ROUTE,
  ASSISTANT_WINDOW_ROUTE,
  ASSISTANT_WRITE_ROUTE,
  ASSISTANT_PENDING_REQUEST_ROUTE,
  ASSISTANT_CONVERSATION_ROUTE,
  pendingRequestBodySchema,
  ASSISTANT_VOICES_ROUTE,
  conversationChoiceBodySchema,
  announceBodySchema,
  identityPatchSchema,
  windowFoldersBodySchema,
  dictateBodySchema,
  type ErrorResponse,
  muteBodySchema,
  simulateBodySchema,
  talkBodySchema,
  windowBodySchema,
  writeBodySchema,
  type AssistantConversations,
} from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import type { AssistantHost } from './assistant-host.ts';
import type { PendingRequestPort } from './pending-request-port.ts';
import type { ProjectConversationChoice } from './project-conversation-choice.ts';

export type { ProjectConversationChoice } from './project-conversation-choice.ts';

const SOCKET_OPEN = 1;

const REFUSALS = {
  muted: 'The assistant is muted. Unmute it to talk.',
  unavailable: 'The assistant is not available on this machine yet.',
  handed_over: 'The conversation is open in Claude Code. Close that terminal to talk here.',
} as const;
const NO_WINDOW = 'The native window of the helper is not installed.';
const NO_PROJECT_CONVERSATIONS = 'Project conversations need the assistant running with its brain.';
export const VOICE_NOT_INSTALLED = 'voice_not_installed';
const NO_PENDING_REQUEST = 'There is no request waiting to be sent.';
const NO_VOICES = 'The voice catalogue is not available on this machine yet.';
const VOICE_INSTALL_REFUSAL_MESSAGES = {
  tls: 'The download was refused: the TLS certificate of the connection was not trusted.',
  checksum: 'The downloaded voice did not match its checksum and was discarded.',
  network: 'The voice server could not be reached.',
  unknown_voice: 'There is no such voice in the catalogue.',
} as const;

interface OfVoice {
  Params: { voiceId: string };
}
const CONVERSATION_REFUSALS = {
  handed_over: 'The conversation is open in Claude Code. Close that terminal to choose another.',
  unknown: 'That conversation is not one of the assistant conversations.',
} as const;
const ANNOUNCE_REFUSALS = {
  muted: REFUSALS.muted,
  unavailable: REFUSALS.unavailable,
  voice_off: 'The voice is off, so nothing is spoken.',
} as const;

export function registerAssistantRoutes(
  server: FastifyInstance,
  assistant: AssistantHost,
  projects?: ProjectConversationChoice,
  pendingRequests?: PendingRequestPort,
): void {
  server.post(ASSISTANT_PENDING_REQUEST_ROUTE, async (request, reply) => {
    const { action } = pendingRequestBodySchema.parse(request.body);
    if (pendingRequests?.act(action) !== 'done') {
      const body: ErrorResponse = { error: 'none', message: NO_PENDING_REQUEST };
      return reply.code(409).send(body);
    }
    return { status: assistant.snapshot().view.status };
  });

  const projectFolder = () => assistant.windowFolder() ?? assistant.conversations().folder;
  const conversations = (): AssistantConversations => {
    const known = assistant.conversations();
    return projects ? { ...known, project: projects.list(projectFolder()) } : known;
  };

  server.get(ASSISTANT_ROUTE, () => assistant.snapshot());

  server.get(ASSISTANTS_ROUTE, () => ({ assistants: assistant.assistants() }));

  server.post(ASSISTANT_OF_WINDOW_ROUTE, (request) => {
    const { folders, windowId } = windowFoldersBodySchema.parse(request.body);
    return { assistant: assistant.windowAssistant(folders, windowId) };
  });

  server.post(ASSISTANT_IDENTITY_ROUTE, async (request, reply) => {
    const patch = identityPatchSchema.parse(request.body);
    const refusal = patch.voice === undefined ? null : assistant.voiceRefusal(patch.voice);
    if (refusal !== null) {
      const body: ErrorResponse = { error: VOICE_NOT_INSTALLED, message: refusal };
      return reply.code(409).send(body);
    }
    return { persona: assistant.changeIdentity(patch) };
  });

  server.post(`${ASSISTANT_ROUTE}/talk`, async (request, reply) => {
    const outcome = assistant.talk(talkBodySchema.parse(request.body).action);
    if (outcome === 'accepted') return reply.code(204).send();
    const body: ErrorResponse = { error: outcome, message: REFUSALS[outcome] };
    return reply.code(409).send(body);
  });

  server.post(ASSISTANT_ANNOUNCE_ROUTE, async (request, reply) => {
    const { text, voice } = announceBodySchema.parse(request.body);
    const outcome = assistant.announce(text, voice);
    if (outcome === 'spoken') return reply.code(204).send();
    const body: ErrorResponse = { error: outcome, message: ANNOUNCE_REFUSALS[outcome] };
    return reply.code(409).send(body);
  });

  server.get(ASSISTANT_VOICES_ROUTE, async (_request, reply) => {
    const voices = assistant.voices();
    if (voices === null) {
      const body: ErrorResponse = { error: 'unavailable', message: NO_VOICES };
      return reply.code(409).send(body);
    }
    return { voices };
  });

  server.post<OfVoice>(`${ASSISTANT_VOICES_ROUTE}/:voiceId/install`, async (request, reply) => {
    const outcome = await assistant.installVoice(request.params.voiceId);
    if (outcome === null) {
      const body: ErrorResponse = { error: 'unavailable', message: NO_VOICES };
      return reply.code(409).send(body);
    }
    if (outcome.kind === 'installed') return { voice: outcome.voice };
    const body: ErrorResponse = {
      error: outcome.reason,
      message: VOICE_INSTALL_REFUSAL_MESSAGES[outcome.reason],
    };
    return reply.code(409).send(body);
  });

  server.get(ASSISTANT_CONVERSATION_ROUTE, () => conversations());

  server.post(ASSISTANT_CONVERSATION_ROUTE, async (request, reply) => {
    const choice = conversationChoiceBodySchema.parse(request.body);
    if ('project' in choice) {
      if (!projects) {
        const body: ErrorResponse = { error: 'unavailable', message: NO_PROJECT_CONVERSATIONS };
        return reply.code(409).send(body);
      }
      const outcome = await projects.attach(projectFolder(), {
        sessionId: choice.project.sessionId,
        reopen: choice.project.reopen === true,
      });
      if ('refused' in outcome) {
        const body: ErrorResponse = { error: outcome.refused, message: outcome.message };
        return reply.code(409).send(body);
      }
      return { ...conversations(), opened: outcome.opened };
    }
    const outcome = assistant.chooseConversation(choice.sessionId);
    if (outcome === 'chosen') {
      projects?.detach(projectFolder(), 'asked');
      return conversations();
    }
    const body: ErrorResponse = { error: outcome, message: CONVERSATION_REFUSALS[outcome] };
    return reply.code(409).send(body);
  });

  server.post(ASSISTANT_WRITE_ROUTE, async (request, reply) => {
    const outcome = assistant.write(writeBodySchema.parse(request.body).text);
    if (outcome === 'sent') return reply.code(204).send();
    const body: ErrorResponse = { error: outcome, message: REFUSALS.unavailable };
    return reply.code(409).send(body);
  });

  server.post(ASSISTANT_DICTATE_ROUTE, async (request, reply) => {
    const { action, sessionId } = dictateBodySchema.parse(request.body);
    const outcome = assistant.dictate(action, sessionId);
    if (outcome === 'accepted') return reply.code(204).send();
    const body: ErrorResponse = { error: outcome, message: REFUSALS[outcome] };
    return reply.code(409).send(body);
  });

  server.post(ASSISTANT_WINDOW_ROUTE, async (request, reply) => {
    const { visible, format, action } = windowBodySchema.parse(request.body);
    const outcome = assistant.showWindow(visible, {
      ...(format === undefined ? {} : { format }),
      ...(action === undefined ? {} : { action }),
    });
    if (outcome === 'unavailable') {
      const body: ErrorResponse = { error: 'unavailable', message: NO_WINDOW };
      return reply.code(409).send(body);
    }
    return { status: assistant.snapshot().view.status };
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

  assistant.scriptedService?.register(server);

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
