import { API_PREFIX } from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import type { SessionManager } from './session-manager.ts';

interface OfProject {
  Params: { projectId: string };
}

export interface OfficeRoutesDependencies {
  manager: SessionManager;
}

export function registerOfficeRoutes(
  server: FastifyInstance,
  { manager }: OfficeRoutesDependencies,
): void {
  const project = `${API_PREFIX}/projects/:projectId`;

  server.get<OfProject>(`${project}/permission-policy`, (request) =>
    manager.permissionPolicyOf(request.params.projectId),
  );
}
