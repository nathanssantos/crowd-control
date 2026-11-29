import {
  ASSISTANT_COMMANDS_ROUTE,
  ASSISTANT_ITEMS_ROUTE,
  type AssistantCommand,
  COMMAND_DEADLINE_MS,
  commandClaimBodySchema,
  commandResultBodySchema,
  itemAnswerBodySchema,
  ROOT_ASSISTANT_ID,
} from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import { NotFound } from '../errors.ts';
import type { WorkspaceManager } from '../workspace-manager.ts';

interface OfItem {
  Params: { itemId: string };
}

interface OfCommand {
  Params: { commandId: string };
}

export interface ScriptedService {
  requestCommand: (command: AssistantCommand) => string;
  register: (server: FastifyInstance) => void;
}

interface ScriptedServiceOptions {
  manager: WorkspaceManager;
  newId: () => string;
  now: () => Date;
}

function registerItemRoutes(
  server: FastifyInstance,
  { manager, newId, now }: ScriptedServiceOptions,
): void {
  const requireWaiting = (itemId: string) => {
    if (!manager.snapshot().assistant?.items.some((item) => item.id === itemId)) {
      throw new NotFound(`item ${itemId}`);
    }
  };

  server.post<OfItem>(`${ASSISTANT_ITEMS_ROUTE}/:itemId/shown`, async (request, reply) => {
    requireWaiting(request.params.itemId);
    manager.recordAssistantEvent({
      type: 'assistant.gate.shown',
      payload: { itemIds: [request.params.itemId], shownAt: now().toISOString() },
    });
    return reply.code(204).send();
  });

  server.post<OfItem>(`${ASSISTANT_ITEMS_ROUTE}/:itemId/answer`, (request) => {
    const { itemId } = request.params;
    requireWaiting(itemId);
    const { decision } = itemAnswerBodySchema.parse(request.body);
    manager.recordAssistantEvent({
      type: 'assistant.gate.decided',
      payload: {
        itemId,
        decision: decision === 'approve' ? 'approved' : 'denied',
        utteranceId: newId(),
        source: 'click',
        replacementItemId: null,
      },
    });
    return {
      refusal: null,
      approved: decision === 'approve' ? [itemId] : [],
      denied: decision === 'deny' ? [itemId] : [],
    };
  });
}

function registerCommandRoutes(
  server: FastifyInstance,
  { manager, claimedBy }: { manager: WorkspaceManager; claimedBy: Map<string, string | null> },
): void {
  server.post<OfCommand>(`${ASSISTANT_COMMANDS_ROUTE}/:commandId/claim`, async (request, reply) => {
    const { commandId } = request.params;
    const { windowId } = commandClaimBodySchema.parse(request.body);
    if (!claimedBy.has(commandId)) throw new NotFound(`command ${commandId}`);
    if (claimedBy.get(commandId) !== null) return reply.code(409).send();
    claimedBy.set(commandId, windowId);
    manager.recordAssistantEvent({
      type: 'assistant.command_claimed',
      payload: { commandId, windowId },
    });
    return reply.code(204).send();
  });

  server.post<OfCommand>(
    `${ASSISTANT_COMMANDS_ROUTE}/:commandId/result`,
    async (request, reply) => {
      const { commandId } = request.params;
      const result = commandResultBodySchema.parse(request.body);
      if (claimedBy.get(commandId) !== result.windowId) {
        throw new NotFound(`command ${commandId}`);
      }
      manager.recordAssistantEvent({
        type: 'assistant.command_finished',
        payload: { commandId, outcome: result.ok ? 'done' : 'failed', message: result.message },
      });
      return reply.code(204).send();
    },
  );
}

export function createScriptedService(options: ScriptedServiceOptions): ScriptedService {
  const { manager, newId, now } = options;
  const claimedBy = new Map<string, string | null>();

  return {
    register: (server) => {
      registerItemRoutes(server, options);
      registerCommandRoutes(server, { manager, claimedBy });
    },
    requestCommand: (command) => {
      const commandId = newId();
      claimedBy.set(commandId, null);
      manager.recordAssistantEvent({
        type: 'assistant.command_requested',
        payload: {
          commandId,
          assistantId: ROOT_ASSISTANT_ID,
          command,
          deadline: new Date(now().getTime() + COMMAND_DEADLINE_MS).toISOString(),
        },
      });
      return commandId;
    },
  };
}
