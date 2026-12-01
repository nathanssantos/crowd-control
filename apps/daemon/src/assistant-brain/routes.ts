import type { AssistantGate } from '@crowd-control/assistant-gate';
import {
  ASSISTANT_COMMANDS_ROUTE,
  ASSISTANT_ITEMS_ROUTE,
  ASSISTANT_MODELS_ROUTE,
  type AssistantModel,
  commandClaimBodySchema,
  commandResultBodySchema,
  type ErrorResponse,
  itemAnswerBodySchema,
  OPEN_IN_CLAUDE_CODE_ROUTE,
  ASSISTANT_PROJECT_OPTIONS_ROUTE,
  type ProjectOptionsBody,
  projectOptionsBodySchema,
  TAKE_BACK_ROUTE,
} from '@crowd-control/protocol';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { NotFound } from '../errors.ts';
import type { AuthorizationFlow } from './authorization.ts';
import type { EventCommandChannel } from './command-channel.ts';
import type { HandOverService } from './hand-over.ts';
import type { ProjectConversationsService } from './project-conversation.ts';
import {
  registerProjectConversationHook,
  registerTerminalHook,
  type TerminalHookOptions,
} from './terminal-hook.ts';
import { registerToolHttp, type ToolHttpOptions } from './tool-http.ts';

export interface AssistantBrainRoutes {
  gate: Pick<AssistantGate, 'items' | 'presentedItems'>;
  models: () => AssistantModel[];
  flow: Pick<AuthorizationFlow, 'shown' | 'click'>;
  handOver: Pick<HandOverService, 'open' | 'takeBack' | 'current'>;
  commands: Pick<EventCommandChannel, 'claim' | 'finish'>;
  tools: ToolHttpOptions;
  terminalHook?: TerminalHookOptions;
  projects?: Pick<ProjectConversationsService, 'hookTarget' | 'list' | 'attach' | 'detach'>;
  projectOptions?: (patch: ProjectOptionsBody) => ProjectOptionsOutcome;
}

export type ProjectOptionsOutcome =
  { outcome: 'applied'; control: 'restart' | 'typed' } | { outcome: 'none' | 'read_only' };

const PROJECT_OPTIONS_REFUSALS = {
  none: 'No project conversation is attached to the voice in this window.',
  read_only:
    'This conversation runs outside VS Code: its model and effort cannot be changed from here.',
} as const;

interface OfItem {
  Params: { itemId: string };
}

interface OfCommand {
  Params: { commandId: string };
}

function conflict(reply: FastifyReply, message: string): FastifyReply {
  const body: ErrorResponse = { error: 'conflict', message };
  return reply.code(409).send(body);
}

function registerItemRoutes(server: FastifyInstance, routes: AssistantBrainRoutes): void {
  const knownItem = (itemId: string) => {
    if (!routes.gate.items().some((item) => item.id === itemId)) {
      throw new NotFound(`item ${itemId}`);
    }
  };

  const { projectOptions } = routes;
  if (projectOptions !== undefined) {
    server.post(ASSISTANT_PROJECT_OPTIONS_ROUTE, async (request, reply) => {
      const result = projectOptions(projectOptionsBodySchema.parse(request.body));
      if (result.outcome === 'applied') return { control: result.control };
      const body: ErrorResponse = {
        error: result.outcome,
        message: PROJECT_OPTIONS_REFUSALS[result.outcome],
      };
      return reply.code(409).send(body);
    });
  }

  server.get(ASSISTANT_ITEMS_ROUTE, () => ({ items: routes.gate.presentedItems() }));
  server.get(ASSISTANT_MODELS_ROUTE, () => ({ models: routes.models() }));

  server.post<OfItem>(`${ASSISTANT_ITEMS_ROUTE}/:itemId/shown`, async (request, reply) => {
    knownItem(request.params.itemId);
    routes.flow.shown(request.params.itemId);
    return reply.code(204).send();
  });

  server.post<OfItem>(`${ASSISTANT_ITEMS_ROUTE}/:itemId/answer`, async (request) => {
    knownItem(request.params.itemId);
    const { decision } = itemAnswerBodySchema.parse(request.body);
    const outcome = await routes.flow.click(request.params.itemId, decision);
    return {
      refusal: outcome.refusal,
      approved: outcome.approved.map((item) => item.id),
      denied: outcome.denied,
    };
  });
}

function registerCommandRoutes(server: FastifyInstance, routes: AssistantBrainRoutes): void {
  server.post<OfCommand>(`${ASSISTANT_COMMANDS_ROUTE}/:commandId/claim`, async (request, reply) => {
    const { windowId } = commandClaimBodySchema.parse(request.body);
    if (!routes.commands.claim(request.params.commandId, windowId)) {
      return conflict(reply, 'Another window claimed this command, or it already ended.');
    }
    return reply.code(204).send();
  });

  server.post<OfCommand>(
    `${ASSISTANT_COMMANDS_ROUTE}/:commandId/result`,
    async (request, reply) => {
      const result = commandResultBodySchema.parse(request.body);
      if (!routes.commands.finish(request.params.commandId, result)) {
        return conflict(reply, 'This window does not hold this command.');
      }
      return reply.code(204).send();
    },
  );
}

export function registerAssistantBrainRoutes(
  server: FastifyInstance,
  routes: AssistantBrainRoutes,
): void {
  registerItemRoutes(server, routes);

  server.get(OPEN_IN_CLAUDE_CODE_ROUTE, () => ({ handOver: routes.handOver.current() }));

  server.post(OPEN_IN_CLAUDE_CODE_ROUTE, () => routes.handOver.open());

  server.post(TAKE_BACK_ROUTE, () => ({ takenBack: routes.handOver.takeBack('asked') }));

  registerCommandRoutes(server, routes);

  registerToolHttp(server, routes.tools);
  if (routes.terminalHook) registerTerminalHook(server, routes.terminalHook);
  const { projects, terminalHook } = routes;
  if (projects && terminalHook) {
    registerProjectConversationHook(server, {
      holdsSecret: terminalHook.holdsSecret,
      targetOf: (token) => projects.hookTarget(token),
      ...(terminalHook.sessionGuidance ? { sessionGuidance: terminalHook.sessionGuidance } : {}),
    });
  }
}
