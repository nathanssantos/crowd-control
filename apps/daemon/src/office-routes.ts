import {
  API_PREFIX,
  adapterDraftBodySchema,
  writeAdapterBodySchema,
} from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import { previewAdapter, readAdapter, writeAdapter } from './adapter.ts';
import type { DaemonConfig } from './config.ts';
import type { SessionManager } from './session-manager.ts';

interface OfProject {
  Params: { projectId: string };
}

export interface OfficeRoutesDependencies {
  config: Pick<DaemonConfig, 'personalSkillsDirectory'>;
  manager: SessionManager;
}

export function registerOfficeRoutes(
  server: FastifyInstance,
  { config, manager }: OfficeRoutesDependencies,
): void {
  const project = `${API_PREFIX}/projects/:projectId`;
  const folders = { personalSkillsDirectory: config.personalSkillsDirectory };

  server.get<OfProject>(`${project}/permission-policy`, (request) =>
    manager.permissionPolicyOf(request.params.projectId),
  );

  server.get<OfProject>(`${project}/adapter`, (request) =>
    readAdapter(manager.projectPath(request.params.projectId), folders),
  );

  server.post<OfProject>(`${project}/adapter/preview`, (request) =>
    previewAdapter(
      manager.projectPath(request.params.projectId),
      folders,
      adapterDraftBodySchema.parse(request.body).values,
    ),
  );

  server.post<OfProject>(`${project}/adapter`, (request) =>
    writeAdapter(
      manager.projectPath(request.params.projectId),
      folders,
      writeAdapterBodySchema.parse(request.body),
    ),
  );
}
