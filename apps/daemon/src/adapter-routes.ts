import {
  API_PREFIX,
  adapterDraftBodySchema,
  writeAdapterBodySchema,
} from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import { previewAdapter, readAdapter, writeAdapter } from './adapter.ts';
import type { DaemonConfig } from './config.ts';
import type { WorkspaceManager } from './workspace-manager.ts';

interface OfProject {
  Params: { projectId: string };
}

export interface AdapterRoutesDependencies {
  config: Pick<DaemonConfig, 'personalSkillsDirectory'>;
  manager: WorkspaceManager;
}

export function registerAdapterRoutes(
  server: FastifyInstance,
  { config, manager }: AdapterRoutesDependencies,
): void {
  const project = `${API_PREFIX}/projects/:projectId`;
  const folders = { personalSkillsDirectory: config.personalSkillsDirectory };

  server.get<OfProject>(`${project}/adapter`, (request) =>
    readAdapter(manager.projectPath(request.params.projectId), folders),
  );

  server.post<OfProject>(`${project}/adapter/preview`, (request) =>
    previewAdapter(
      { projectPath: manager.projectPath(request.params.projectId), folders },
      adapterDraftBodySchema.parse(request.body).values,
    ),
  );

  server.post<OfProject>(`${project}/adapter`, (request) =>
    writeAdapter(
      { projectPath: manager.projectPath(request.params.projectId), folders },
      writeAdapterBodySchema.parse(request.body),
    ),
  );
}
