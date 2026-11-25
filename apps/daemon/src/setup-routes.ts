import {
  API_PREFIX,
  choosePythonBodySchema,
  chooseProjectsFolderBodySchema,
  decideSetupNoteBodySchema,
  openTerminalBodySchema,
  saveSetupIdentityBodySchema,
  saveSetupKeyBodySchema,
  TERMINALS_ROUTE,
  terminalClientMessageSchema,
  type TerminalServerMessage,
  terminalSizeSchema,
} from '@crowd-control/protocol';
import type { FastifyInstance } from 'fastify';
import { Refused, type SessionManager } from './session-manager.ts';
import type { SetupServices } from './setup-services.ts';

const SOCKET_OPEN = 1;
const CLOSED_NORMALLY = 1000;
const UNKNOWN_TERMINAL = 4404;
const TERMINAL_DID_NOT_START = 4500;

export interface SetupRoutesDependencies {
  manager: SessionManager;
  services: SetupServices;
}

interface ProjectRoute {
  Params: { projectId: string };
}

export function registerSetupRoutes(
  server: FastifyInstance,
  { manager, services }: SetupRoutesDependencies,
): void {
  const { desk, connections, machine, terminals } = services;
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
      await desk.saveKey(placeOf(request.params.projectId), request.params.name, body.data);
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

  server.get<{ Params: { terminalId: string } }>(
    `${TERMINALS_ROUTE}/:terminalId/socket`,
    { websocket: true },
    (socket, request) => {
      const send = (message: TerminalServerMessage) => {
        if (socket.readyState !== SOCKET_OPEN) return;
        socket.send(JSON.stringify(message));
        if (message.type === 'exit') socket.close(CLOSED_NORMALLY);
      };
      const size = terminalSizeSchema.safeParse(request.query);
      if (!size.success) {
        socket.close(UNKNOWN_TERMINAL);
        return;
      }
      let attached;
      try {
        attached = terminals.attach(request.params.terminalId, size.data, send);
      } catch {
        socket.close(TERMINAL_DID_NOT_START);
        return;
      }
      if (!attached) {
        socket.close(UNKNOWN_TERMINAL);
        return;
      }
      const terminal = attached;
      socket.on('message', (raw: Buffer) => {
        const message = terminalClientMessageSchema.safeParse(jsonOrNull(raw.toString('utf8')));
        if (!message.success) return;
        if (message.data.type === 'input') terminal.write(message.data.data);
        else terminal.resize(message.data.size);
      });
      socket.on('close', terminal.detach);
      socket.on('error', terminal.detach);
    },
  );
}

function jsonOrNull(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
