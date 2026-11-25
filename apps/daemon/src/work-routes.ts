import { API_PREFIX, moveCardBodySchema } from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import { boardOptions, createBoard } from './board.ts';
import type { DaemonConfig } from './config.ts';
import { createDeliveryReader, deliveryReaderOptions } from './deliveries.ts';
import { readWorkActions } from './project-config.ts';
import type { SessionManager } from './session-manager.ts';
import { createWorkItems } from './work-items.ts';
import type { WorkReader } from './work.ts';

interface OfProject {
  Params: { projectId: string };
}

interface OfCard {
  Params: { projectId: string; key: string };
}

export interface WorkRoutesDependencies {
  config: DaemonConfig;
  work: WorkReader;
  manager: SessionManager;
}

export function registerWorkRoutes(
  server: FastifyInstance,
  { config, work, manager }: WorkRoutesDependencies,
): void {
  const now = () => new Date();
  const board = createBoard(boardOptions(config, work));
  const items = createWorkItems({ board, work, manager, now });
  const deliveries = createDeliveryReader(deliveryReaderOptions(config, now));
  const project = `${API_PREFIX}/projects/:projectId`;
  const card = `${project}/work/items/:key`;

  server.get<OfProject>(`${project}/work/board`, (request) =>
    board.rules(manager.projectPath(request.params.projectId)),
  );

  server.get<OfProject>(`${project}/work/actions`, (request) =>
    readWorkActions(manager.projectPath(request.params.projectId)),
  );

  server.get<OfCard>(card, async (request) => ({
    item: await items.detail(request.params.projectId, request.params.key),
  }));

  server.get<OfCard>(`${card}/hours`, (request) =>
    board.hours(manager.projectPath(request.params.projectId), request.params.key),
  );

  server.post<OfCard>(`${card}/move/check`, (request) =>
    board.checkMove(
      manager.projectPath(request.params.projectId),
      request.params.key,
      moveCardBodySchema.parse(request.body),
    ),
  );

  server.post<OfCard>(`${card}/move`, (request) =>
    items.move(
      request.params.projectId,
      request.params.key,
      moveCardBodySchema.parse(request.body),
    ),
  );

  server.get<OfProject>(`${project}/deliveries`, (request) =>
    deliveries.latest(manager.projectPath(request.params.projectId)),
  );

  server.post<OfProject>(`${project}/deliveries/measure`, (request) =>
    deliveries.measure(manager.projectPath(request.params.projectId)),
  );
}
