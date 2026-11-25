import type { Connector } from '@crowd-control/connector-kit';
import {
  API_PREFIX,
  estimatePlanItemBodySchema,
  orderPlanDayBodySchema,
} from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import type { DaemonConfig } from './config.ts';
import type { EventStore } from './event-store.ts';
import { createPlanning } from './planning.ts';
import type { SessionManager } from './session-manager.ts';
import { createSourceRegistry, daemonConnectors } from './sources.ts';
import type { WorkReader } from './work.ts';

interface OfProject {
  Params: { projectId: string };
}

export interface PlanningRoutesDependencies {
  config: DaemonConfig;
  work: WorkReader;
  manager: SessionManager;
  store: EventStore;
  connectors?: Connector[];
}

export function registerPlanningRoutes(
  server: FastifyInstance,
  { config, work, manager, store, connectors }: PlanningRoutesDependencies,
): void {
  const now = () => new Date();
  const sources = createSourceRegistry({
    connectors: connectors ?? daemonConnectors(config, work),
    now,
  });
  const planning = createPlanning({ store, manager, sources });
  const project = `${API_PREFIX}/projects/:projectId`;

  server.get<OfProject>(`${project}/sources`, (request) =>
    sources.latest(request.params.projectId, manager.projectPath(request.params.projectId)),
  );

  server.post<OfProject>(`${project}/sources/sync`, (request) =>
    sources.sync(request.params.projectId, manager.projectPath(request.params.projectId)),
  );

  server.get(`${API_PREFIX}/plan`, () => planning.view());

  server.post(`${API_PREFIX}/plan/sync`, () => planning.sync());

  server.post(`${API_PREFIX}/plan/day`, (request) =>
    planning.orderDay(orderPlanDayBodySchema.parse(request.body)),
  );

  server.post(`${API_PREFIX}/plan/estimate`, (request) =>
    planning.estimate(estimatePlanItemBodySchema.parse(request.body)),
  );
}
