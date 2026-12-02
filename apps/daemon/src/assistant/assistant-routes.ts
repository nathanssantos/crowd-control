import {
  ASSISTANT_ANNOUNCE_ROUTE,
  ASSISTANT_IDENTITY_ROUTE,
  ASSISTANT_OF_WINDOW_ROUTE,
  ASSISTANT_WINDOW_FACE_ROUTE,
  ASSISTANTS_ROUTE,
  ASSISTANT_DICTATE_ROUTE,
  ASSISTANT_LEVELS_SOCKET_PATH,
  ASSISTANT_ROUTE,
  ASSISTANT_WINDOW_ROUTE,
  ASSISTANT_PENDING_REQUEST_ROUTE,
  ASSISTANT_CONVERSATION_ROUTE,
  pendingRequestBodySchema,
  ASSISTANT_VOICES_ROUTE,
  conversationChoiceBodySchema,
  announceBodySchema,
  identityPatchSchema,
  windowFoldersBodySchema,
  windowFaceBodySchema,
  dictateBodySchema,
  faceFolderBodySchema,
  type ErrorResponse,
  muteBodySchema,
  simulateBodySchema,
  talkBodySchema,
  windowBodySchema,
  type AssistantConversations,
} from '@crowd-control/protocol';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { AssistantHost } from './assistant-host.ts';
import { registerAttachmentRoutes } from './attachment-routes.ts';
import type { PendingRequestPort } from './pending-request-port.ts';
import type { ProjectConversationChoice } from './project-conversation-choice.ts';
import { registerWakeDiagnosticsRoutes } from './wake-diagnostics-routes.ts';

export type { ProjectConversationChoice } from './project-conversation-choice.ts';

const SOCKET_OPEN = 1;

const REFUSALS = {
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
  unavailable: REFUSALS.unavailable,
  voice_off: 'The voice is off, so nothing is spoken.',
} as const;

export interface AssistantRoutes {
  assistant: AssistantHost;
  projects: ProjectConversationChoice | null;
  pendingRequests?: PendingRequestPort;
}

function refused(reply: FastifyReply, body: ErrorResponse) {
  return reply.code(409).send(body);
}

function projectFolderOf(assistant: AssistantHost): string {
  return assistant.windowFolder() ?? assistant.conversations().folder;
}

function registerIdentityRoutes(
  server: FastifyInstance,
  { assistant, pendingRequests, projects }: AssistantRoutes,
): void {
  server.post(ASSISTANT_PENDING_REQUEST_ROUTE, async (request, reply) => {
    const { action, folder } = pendingRequestBodySchema.parse(request.body);
    if (pendingRequests?.act(action, folder) !== 'done') {
      return refused(reply, { error: 'none', message: NO_PENDING_REQUEST });
    }
    return { status: assistant.snapshot().view.status };
  });

  server.get(ASSISTANT_ROUTE, () => assistant.snapshot());

  server.get(ASSISTANTS_ROUTE, () => ({ assistants: assistant.assistants() }));

  server.post(ASSISTANT_OF_WINDOW_ROUTE, (request) => {
    const { folders, sessionId } = windowFoldersBodySchema.parse(request.body);
    const windowAssistant = assistant.windowAssistant(folders);
    const folder = projectFolderOf(assistant);
    if (sessionId !== null && projects?.followSession !== undefined) {
      projects.followSession({ folder, sessionId });
    } else projects?.follow?.(folder);
    return { assistant: windowAssistant };
  });

  server.post(ASSISTANT_WINDOW_FACE_ROUTE, (request) => {
    const { folder } = windowFaceBodySchema.parse(request.body);
    assistant.placeWindowFace(folder);
    projects?.followBehind?.(folder);
    return { face: assistant.snapshot().view.windows[folder] ?? null };
  });

  server.post(ASSISTANT_IDENTITY_ROUTE, async (request, reply) => {
    const patch = identityPatchSchema.parse(request.body);
    const refusal = patch.voice === undefined ? null : assistant.voiceRefusal(patch.voice);
    if (refusal !== null) {
      return refused(reply, { error: VOICE_NOT_INSTALLED, message: refusal });
    }
    return { persona: assistant.changeIdentity(patch) };
  });

  server.get(`${ASSISTANT_ROUTE}/persona`, () => assistant.persona());

  server.post(`${ASSISTANT_ROUTE}/persona/restore`, () => assistant.restorePersona());
}

function registerSpeechRoutes(server: FastifyInstance, assistant: AssistantHost): void {
  server.post(`${ASSISTANT_ROUTE}/talk`, async (request, reply) => {
    const outcome = assistant.talk(talkBodySchema.parse(request.body).action);
    if (outcome === 'accepted') return reply.code(204).send();
    return refused(reply, { error: outcome, message: REFUSALS[outcome] });
  });

  server.post(ASSISTANT_ANNOUNCE_ROUTE, async (request, reply) => {
    const { text, voice } = announceBodySchema.parse(request.body);
    const outcome = assistant.announce(text, voice);
    if (outcome === 'spoken') return reply.code(204).send();
    return refused(reply, { error: outcome, message: ANNOUNCE_REFUSALS[outcome] });
  });

  server.post(ASSISTANT_DICTATE_ROUTE, async (request, reply) => {
    const { action, sessionId } = dictateBodySchema.parse(request.body);
    const outcome = assistant.dictate(action, sessionId);
    if (outcome === 'accepted') return reply.code(204).send();
    return refused(reply, { error: outcome, message: REFUSALS[outcome] });
  });

  server.post(`${ASSISTANT_ROUTE}/mute`, (request) => ({
    status: assistant.setMuted(muteBodySchema.parse(request.body).muted),
  }));

  server.post(`${ASSISTANT_ROUTE}/stop`, async (request, reply) => {
    assistant.stopSpeaking(faceFolderBodySchema.parse(request.body ?? {}).folder);
    return reply.code(204).send();
  });

  server.post(`${ASSISTANT_ROUTE}/interrupt`, async (request, reply) => {
    assistant.interruptRootTurn(faceFolderBodySchema.parse(request.body ?? {}).folder);
    return reply.code(204).send();
  });
}

function registerVoiceRoutes(server: FastifyInstance, assistant: AssistantHost): void {
  server.get(ASSISTANT_VOICES_ROUTE, async (_request, reply) => {
    const voices = assistant.voices();
    if (voices === null) return refused(reply, { error: 'unavailable', message: NO_VOICES });
    return { voices };
  });

  server.post<OfVoice>(`${ASSISTANT_VOICES_ROUTE}/:voiceId/install`, async (request, reply) => {
    const outcome = await assistant.installVoice(request.params.voiceId);
    if (outcome === null) return refused(reply, { error: 'unavailable', message: NO_VOICES });
    if (outcome.kind === 'installed') return { voice: outcome.voice };
    return refused(reply, {
      error: outcome.reason,
      message: VOICE_INSTALL_REFUSAL_MESSAGES[outcome.reason],
    });
  });
}

function registerConversationRoutes(
  server: FastifyInstance,
  { assistant, projects }: AssistantRoutes,
): void {
  const projectFolder = () => projectFolderOf(assistant);
  const conversations = (): AssistantConversations => {
    const known = assistant.conversations();
    return projects ? { ...known, project: projects.list(projectFolder()) } : known;
  };

  server.get(ASSISTANT_CONVERSATION_ROUTE, () => conversations());

  server.post(ASSISTANT_CONVERSATION_ROUTE, async (request, reply) => {
    const choice = conversationChoiceBodySchema.parse(request.body);
    if ('project' in choice) {
      if (!projects) {
        return refused(reply, { error: 'unavailable', message: NO_PROJECT_CONVERSATIONS });
      }
      const outcome = await projects.attach(projectFolder(), {
        sessionId: choice.project.sessionId,
        reopen: choice.project.reopen === true,
      });
      if ('refused' in outcome) {
        return refused(reply, { error: outcome.refused, message: outcome.message });
      }
      return { ...conversations(), opened: outcome.opened };
    }
    const outcome = assistant.chooseConversation(choice.sessionId);
    if (outcome === 'chosen') {
      projects?.detach(projectFolder(), 'asked');
      return conversations();
    }
    return refused(reply, { error: outcome, message: CONVERSATION_REFUSALS[outcome] });
  });
}

function registerWindowRoutes(server: FastifyInstance, assistant: AssistantHost): void {
  server.post(ASSISTANT_WINDOW_ROUTE, async (request, reply) => {
    const { visible, format, action } = windowBodySchema.parse(request.body);
    const outcome = assistant.showWindow(visible, {
      ...(format === undefined ? {} : { format }),
      ...(action === undefined ? {} : { action }),
    });
    if (outcome === 'unavailable') {
      return refused(reply, { error: 'unavailable', message: NO_WINDOW });
    }
    return { status: assistant.snapshot().view.status };
  });

  server.get(ASSISTANT_LEVELS_SOCKET_PATH, { websocket: true }, (socket) => {
    const unsubscribe = assistant.levels.subscribe((frame) => {
      if (socket.readyState === SOCKET_OPEN) socket.send(JSON.stringify(frame));
    });
    socket.on('close', unsubscribe);
    socket.on('error', unsubscribe);
  });
}

export function registerAssistantRoutes(server: FastifyInstance, routes: AssistantRoutes): void {
  const { assistant } = routes;
  registerIdentityRoutes(server, routes);
  registerSpeechRoutes(server, assistant);
  registerVoiceRoutes(server, assistant);
  registerConversationRoutes(server, routes);
  registerWindowRoutes(server, assistant);
  registerWakeDiagnosticsRoutes(server, () => assistant.wakeDiagnostics());
  registerAttachmentRoutes(server, assistant);

  assistant.scriptedService?.register(server);

  const { simulate } = assistant;
  if (simulate !== null) {
    server.post(`${ASSISTANT_ROUTE}/simulate`, (request) =>
      simulate(simulateBodySchema.parse(request.body)),
    );
  }
}
