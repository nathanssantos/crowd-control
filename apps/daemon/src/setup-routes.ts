import {
  API_PREFIX,
  choosePythonBodySchema,
  chooseProjectsFolderBodySchema,
  closeTerminalBodySchema,
  decideSetupNoteBodySchema,
  openTerminalBodySchema,
  saveSetupIdentityBodySchema,
  saveSetupKeyBodySchema,
  TERMINALS_ROUTE,
} from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import { NotFound, Refused } from './errors.ts';
import type { SetupServices } from './setup-services.ts';
import type { WorkspaceManager } from './workspace-manager.ts';

export interface SetupRoutesDependencies {
  manager: WorkspaceManager;
  services: SetupServices;
}

interface ProjectRoute {
  Params: { projectId: string };
}

function registerProjectSetupRoutes(
  server: FastifyInstance,
  { manager, services }: SetupRoutesDependencies,
): void {
  const { desk, connections } = services;
  const placeOf = (projectId: string) => ({ id: projectId, path: manager.projectPath(projectId) });
  const project = `${API_PREFIX}/projects/:projectId`;

  server.get<ProjectRoute>(`${project}/setup`, (request) =>
    desk.read(manager.projectPath(request.params.projectId)),
  );

  server.post<{ Params: { projectId: string; name: string } }>(
    `${project}/setup/keys/:name`,
    async (request, reply) => {
      const body = saveSetupKeyBodySchema.safeParse(request.body);
      if (!body.success) throw new Refused('The value has to be one line of text.');
      await desk.saveKey(placeOf(request.params.projectId), {
        name: request.params.name,
        body: body.data,
      });
      return reply.code(204).send();
    },
  );

  server.post<ProjectRoute>(`${project}/setup/identity`, async (request, reply) => {
    const body = saveSetupIdentityBodySchema.parse(request.body);
    await desk.saveIdentity(placeOf(request.params.projectId), body);
    return reply.code(204).send();
  });

  server.post<ProjectRoute>(`${project}/setup/notes`, async (request, reply) => {
    const body = decideSetupNoteBodySchema.parse(request.body);
    await desk.decideNote(placeOf(request.params.projectId), body);
    return reply.code(204).send();
  });

  server.get<ProjectRoute>(`${project}/connections`, (request) =>
    connections.latest(manager.projectPath(request.params.projectId)),
  );

  server.post<ProjectRoute>(`${project}/connections/check`, (request) =>
    connections.check(manager.projectPath(request.params.projectId)),
  );
}

function registerMachineRoutes(
  server: FastifyInstance,
  { manager, services }: SetupRoutesDependencies,
): void {
  const { machine, terminals } = services;
  server.post(`${API_PREFIX}/machine-check`, () => machine.check());

  server.post(`${API_PREFIX}/machine/python`, async (request) => {
    const { path } = choosePythonBodySchema.parse(request.body);
    const skillsPython = await machine.acceptPython(path);
    return { settings: manager.updateSettings({ skillsPython }) };
  });

  server.post(`${API_PREFIX}/machine/projects-folder`, (request) => {
    const { path } = chooseProjectsFolderBodySchema.parse(request.body);
    const projectsFolder = machine.acceptProjectsFolder(path);
    return { settings: manager.updateSettings({ projectsFolder }) };
  });

  server.get(TERMINALS_ROUTE, () => ({ openings: terminals.openings() }));

  server.post(TERMINALS_ROUTE, (request) =>
    terminals.open(openTerminalBodySchema.parse(request.body).purpose),
  );

  server.get<{ Params: { terminalId: string } }>(`${TERMINALS_ROUTE}/:terminalId`, (request) => {
    const opened = terminals.fetch(request.params.terminalId);
    if (!opened) throw new NotFound(`terminal ${request.params.terminalId}`);
    return opened;
  });

  server.post<{ Params: { terminalId: string } }>(
    `${TERMINALS_ROUTE}/:terminalId/closed`,
    async (request, reply) => {
      terminals.close(request.params.terminalId, closeTerminalBodySchema.parse(request.body));
      return reply.code(204).send();
    },
  );
}

export function registerSetupRoutes(
  server: FastifyInstance,
  dependencies: SetupRoutesDependencies,
): void {
  registerProjectSetupRoutes(server, dependencies);
  registerMachineRoutes(server, dependencies);
}
