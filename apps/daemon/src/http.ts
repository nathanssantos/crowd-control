import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import {
  addAccountBodySchema,
  API_PREFIX,
  ASSISTANT_LEVELS_SOCKET_PATH,
  accountChangedBodySchema,
  changeObservationBodySchema,
  type ErrorResponse,
  EVENTS_SOCKET_PATH,
  EVENTS_TICKET_LIFE_MS,
  EVENTS_TICKET_PARAMETER,
  EVENTS_TICKET_ROUTE,
  type EventsTicket,
  markLoopItemBodySchema,
  OBSERVATION_CONFIG_DIRECTORY_HEADER,
  OBSERVATION_PID_HEADER,
  OBSERVATION_ROUTE,
  OBSERVATION_SECRET_HEADER,
  OBSERVATION_TERM_PROGRAM_HEADER,
  orderAccountsBodySchema,
  pauseLoopBodySchema,
  PROTOCOL_VERSION,
  registerProjectBodySchema,
  type ServerInfo,
  SESSION_COOKIE,
  setLoopModeBodySchema,
  setLoopStatusBodySchema,
  settingsBodySchema,
  TERMINAL_SESSIONS_ROUTE,
  TOKEN_HEADER,
  updateAccountBodySchema,
  waitingItemBodySchema,
  VSCODE_WORKBENCH_FRAME_ANCESTOR,
  WEBVIEW_FRAME_ANCESTOR,
} from '@crowd-control/protocol';
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import { z } from 'zod';
import { registerAdapterRoutes } from './adapter-routes.ts';
import type { AssistantHost } from './assistant/assistant-host.ts';
import { registerAssistantRoutes, VOICE_NOT_INSTALLED } from './assistant/assistant-routes.ts';
import {
  type AssistantBrainRoutes,
  registerAssistantBrainRoutes,
} from './assistant-brain/routes.ts';
import type { DaemonConfig } from './config.ts';
import { listDirectory, NotADirectory } from './directories.ts';
import { NotFound, Refused } from './errors.ts';
import type { EventStore } from './event-store.ts';
import {
  LoopBridgeFailed,
  LoopChangeRefused,
  LoopNotFound,
  type LoopReader,
  LoopSkillMissing,
} from './loops.ts';
import { ObservationRefused } from './observation/hook-installer.ts';
import type { ObservationServices } from './observation/observation-services.ts';
import type { PendingWatcher } from './pending-watcher.ts';
import type { ProcessOfHook } from './observation/terminal-watch.ts';
import { type AccessPolicy, bearerTokenOf, createTicketBox } from './security.ts';
import { type SetupCheck, SetupCheckFailed } from './setup-check.ts';
import { registerSetupRoutes } from './setup-routes.ts';
import type { SetupServices } from './setup-services.ts';
import type { WorkspaceManager } from './workspace-manager.ts';

const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365; // 1 year
const AUTH_PATH = '/auth';
const SOCKET_OPEN = 1;
const WEB_BUILD_ID_LENGTH = 16;
const OBSERVATION_BODY_LIMIT = 16 * 1024 * 1024; // 16 MB
const HOOK_HEADER_LENGTH = 4_096;
const FRAME_POLICY = `frame-ancestors 'self' ${WEBVIEW_FRAME_ANCESTOR} ${VSCODE_WORKBENCH_FRAME_ANCESTOR}`;

const eventsQuerySchema = z.object({ after: z.coerce.number().int().nonnegative().default(0) });
const directoryQuerySchema = z.object({ path: z.string().optional() });
const authQuerySchema = z.object({ token: z.string().optional() });
const ticketQuerySchema = z.object({ [EVENTS_TICKET_PARAMETER]: z.string().optional() });
const TICKETED_SOCKETS: ReadonlySet<string> = new Set([
  EVENTS_SOCKET_PATH,
  ASSISTANT_LEVELS_SOCKET_PATH,
]);

export interface ServerDependencies {
  config: DaemonConfig;
  access: AccessPolicy;
  store: EventStore;
  manager: WorkspaceManager;
  now?: () => Date;
  loops: LoopReader;
  setup: SetupCheck;
  setupServices?: SetupServices;
  pendings: Pick<PendingWatcher, 'check'>;
  observation: ObservationServices;
  assistant?: AssistantHost;
  assistantBrain?: AssistantBrainRoutes;
}

interface OfProject {
  Params: { projectId: string };
}

interface OfLoop {
  Params: { projectId: string; scope: string };
}

export async function buildServer(dependencies: ServerDependencies): Promise<FastifyInstance> {
  const { config, access, store, manager, loops, setup, pendings } = dependencies;
  const { terminals, hooks, holdsHookSecret } = dependencies.observation;
  const tickets = createTicketBox(EVENTS_TICKET_LIFE_MS, dependencies.now);
  const server = Fastify({ logger: false });
  await server.register(fastifyCookie);
  await server.register(fastifyWebsocket);

  server.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, body, done) => {
    const text = typeof body === 'string' ? body : body.toString('utf8');
    if (text.trim().length === 0) {
      done(null, undefined);
      return;
    }
    try {
      done(null, JSON.parse(text));
    } catch {
      done(new Refused('the body is not valid JSON'));
    }
  });

  server.addHook('onRequest', async (request, reply) => {
    if (!access.isKnownHost(request.headers.host)) {
      return refuse(reply, 403, 'unknown_host', 'This address is not served here.');
    }
    const path = request.url.split('?')[0] ?? '';
    if (!path.startsWith(`${API_PREFIX}/`)) return;
    const isSocketUpgrade = request.headers.upgrade?.toLowerCase() === 'websocket';
    const signedIn =
      access.holdsToken(request.cookies[SESSION_COOKIE]) ||
      access.holdsToken(bearerTokenOf(headerOf(request.headers[TOKEN_HEADER])));
    const holdsTicket =
      !signedIn &&
      isSocketUpgrade &&
      TICKETED_SOCKETS.has(path) &&
      tickets.redeem(ticketQuerySchema.safeParse(request.query).data?.[EVENTS_TICKET_PARAMETER]);
    if (!signedIn && !holdsTicket) {
      return refuse(
        reply,
        401,
        'not_signed_in',
        'Open the link the service printed when it started.',
      );
    }
    if (
      access.needsOrigin(request.method, isSocketUpgrade) &&
      !access.isTrustedOrigin(request.headers.origin)
    ) {
      return refuse(reply, 403, 'untrusted_origin', 'This request did not come from the panel.');
    }
  });

  server.addHook('onSend', async (_request, reply, payload) => {
    if (!reply.hasHeader('content-security-policy')) {
      void reply.header('content-security-policy', FRAME_POLICY);
    }
    return payload;
  });

  server.setErrorHandler((error, _request, reply) => {
    if (
      error instanceof NotFound ||
      error instanceof LoopNotFound ||
      error instanceof LoopSkillMissing
    ) {
      return refuse(reply, 404, 'not_found', error.message);
    }
    if (error instanceof LoopBridgeFailed || error instanceof SetupCheckFailed) {
      return refuse(reply, 502, 'failed', error.message);
    }
    if (
      error instanceof Refused ||
      error instanceof NotADirectory ||
      error instanceof LoopChangeRefused ||
      error instanceof ObservationRefused ||
      error instanceof z.ZodError
    ) {
      return refuse(reply, 400, 'refused', error.message);
    }
    const message = error instanceof Error ? error.message : 'unexpected failure';
    const status = statusOf(error);
    return status >= 400 && status < 500
      ? refuse(reply, status, 'refused', message)
      : refuse(reply, 500, 'failed', message);
  });

  server.post(OBSERVATION_ROUTE, { bodyLimit: OBSERVATION_BODY_LIMIT }, async (request, reply) => {
    const fromABrowser = request.headers.origin !== undefined;
    if (fromABrowser || !holdsHookSecret(headerOf(request.headers[OBSERVATION_SECRET_HEADER]))) {
      return refuse(reply, 403, 'not_a_hook', 'Only the hooks of this installation report here.');
    }
    terminals.receive(request.body, processOfHook(request.headers));
    return reply.code(204).send();
  });

  server.get(AUTH_PATH, async (request, reply) => {
    const { token } = authQuerySchema.parse(request.query);
    if (!access.holdsToken(token)) {
      return refuse(reply, 401, 'not_signed_in', 'This link is not valid for this installation.');
    }
    return reply
      .setCookie(SESSION_COOKIE, access.token, {
        httpOnly: true,
        sameSite: 'strict',
        path: '/',
        maxAge: COOKIE_MAX_AGE_SECONDS,
      })
      .redirect('/');
  });

  server.get(`${API_PREFIX}/info`, (): ServerInfo => ({
    protocolVersion: PROTOCOL_VERSION,
    lastEventId: store.lastEventId(),
    webBuildId: webBuildIdOf(config.webDistDirectory),
  }));

  server.get(`${API_PREFIX}/workspace`, () => manager.snapshot());

  server.post(EVENTS_TICKET_ROUTE, (): EventsTicket => tickets.issue());

  server.post<{ Params: { terminalId: string } }>(
    `${TERMINAL_SESSIONS_ROUTE}/:terminalId/account-changed`,
    async (request, reply) => {
      manager.recordAccountChange(
        request.params.terminalId,
        accountChangedBodySchema.parse(request.body),
      );
      return reply.code(204).send();
    },
  );

  server.get(`${API_PREFIX}/directories`, (request) =>
    listDirectory(
      directoryQuerySchema.parse(request.query).path,
      manager.snapshot().settings.projectsFolder ?? config.browseRoot,
    ),
  );

  server.post(`${API_PREFIX}/projects`, (request) => {
    const body = registerProjectBodySchema.parse(request.body);
    return { project: manager.registerProject(body.path, body.name) };
  });

  server.delete<OfProject>(`${API_PREFIX}/projects/:projectId`, async (request, reply) => {
    manager.removeProject(request.params.projectId);
    return reply.code(204).send();
  });

  server.post(`${API_PREFIX}/accounts`, (request) =>
    manager.addAccount(addAccountBodySchema.parse(request.body).label),
  );

  server.post(`${API_PREFIX}/accounts/order`, (request) => ({
    accountIds: manager.orderAccounts(orderAccountsBodySchema.parse(request.body).accountIds),
  }));

  server.post<{ Params: { accountId: string } }>(
    `${API_PREFIX}/accounts/:accountId`,
    (request) => ({
      account: manager.updateAccount(
        request.params.accountId,
        updateAccountBodySchema.parse(request.body),
      ),
    }),
  );

  server.post<{ Params: { accountId: string } }>(
    `${API_PREFIX}/accounts/:accountId/check`,
    (request) => manager.checkAccount(request.params.accountId),
  );

  server.delete<{ Params: { accountId: string } }>(
    `${API_PREFIX}/accounts/:accountId`,
    async (request, reply) => {
      manager.removeAccount(request.params.accountId);
      return reply.code(204).send();
    },
  );

  server.post(`${API_PREFIX}/settings`, async (request, reply) => {
    const body = settingsBodySchema.parse(request.body);
    const voice = body.assistant?.voice;
    const refusal =
      voice === undefined ? null : (dependencies.assistant?.voiceRefusal(voice) ?? null);
    if (refusal !== null) {
      const refused: ErrorResponse = { error: VOICE_NOT_INSTALLED, message: refusal };
      return reply.code(409).send(refused);
    }
    return { settings: manager.updateSettings(body) };
  });

  server.post(`${API_PREFIX}/alerts/test`, async (_request, reply) => {
    manager.testAlert();
    return reply.code(204).send();
  });

  server.post<OfProject>(`${API_PREFIX}/projects/:projectId/setup-check`, (request) =>
    setup.check(manager.projectPath(request.params.projectId)),
  );

  server.post<OfProject>(`${API_PREFIX}/projects/:projectId/pendings/check`, async (request) => {
    manager.projectPath(request.params.projectId);
    return { pendings: await pendings.check(request.params.projectId, { collect: true }) };
  });

  registerAdapterRoutes(server, { config, manager });

  server.get<OfProject>(`${API_PREFIX}/projects/:projectId/loops`, (request) =>
    loops.list(manager.projectPath(request.params.projectId)),
  );

  server.get<OfLoop>(`${API_PREFIX}/projects/:projectId/loops/:scope`, async (request) => ({
    ledger: await loops.read(manager.projectPath(request.params.projectId), request.params.scope),
  }));

  server.post<{ Params: { projectId: string; scope: string; itemNumber: string } }>(
    `${API_PREFIX}/projects/:projectId/loops/:scope/items/:itemNumber`,
    async (request) => ({
      ledger: await loops.markItem(
        manager.projectPath(request.params.projectId),
        request.params.scope,
        request.params.itemNumber,
        markLoopItemBodySchema.parse(request.body).state,
      ),
    }),
  );

  server.post<OfLoop>(`${API_PREFIX}/projects/:projectId/loops/:scope/status`, async (request) => {
    const { projectId, scope } = request.params;
    const { status } = setLoopStatusBodySchema.parse(request.body);
    const ledger = await loops.setStatus(manager.projectPath(projectId), scope, status);
    await pendings.check(projectId, { collect: false });
    return { ledger };
  });

  server.post<OfLoop>(`${API_PREFIX}/projects/:projectId/loops/:scope/pause`, async (request) => ({
    ledger: await loops.pause(
      manager.projectPath(request.params.projectId),
      request.params.scope,
      pauseLoopBodySchema.parse(request.body).question,
    ),
  }));

  server.post<OfLoop>(`${API_PREFIX}/projects/:projectId/loops/:scope/resume`, async (request) => ({
    ledger: await loops.resume(manager.projectPath(request.params.projectId), request.params.scope),
  }));

  server.post<OfLoop>(`${API_PREFIX}/projects/:projectId/loops/:scope/mode`, async (request) => ({
    ledger: await loops.setMode(
      manager.projectPath(request.params.projectId),
      request.params.scope,
      setLoopModeBodySchema.parse(request.body).mode,
    ),
  }));

  server.post(`${API_PREFIX}/waiting/dismiss`, async (request, reply) => {
    manager.dismissWaiting(waitingItemBodySchema.parse(request.body).key);
    return reply.status(204).send();
  });

  server.post(`${API_PREFIX}/waiting/restore`, async (request, reply) => {
    manager.restoreWaiting(waitingItemBodySchema.parse(request.body).key);
    return reply.status(204).send();
  });

  server.get(`${API_PREFIX}/observation`, () => hooks.status());

  server.post(`${API_PREFIX}/observation/install`, (request) =>
    hooks.install(changeObservationBodySchema.parse(request.body).fingerprint),
  );

  server.post(`${API_PREFIX}/observation/uninstall`, (request) =>
    hooks.uninstall(changeObservationBodySchema.parse(request.body).fingerprint),
  );

  if (dependencies.setupServices) {
    registerSetupRoutes(server, { manager, services: dependencies.setupServices });
  }

  if (dependencies.assistant) {
    registerAssistantRoutes(
      server,
      dependencies.assistant,
      dependencies.assistantBrain?.projects ?? dependencies.assistant.scriptedProjects ?? undefined,
      dependencies.assistant.scriptedPendingRequests ?? undefined,
    );
  }
  if (dependencies.assistantBrain) {
    registerAssistantBrainRoutes(server, dependencies.assistantBrain);
  }

  server.get(EVENTS_SOCKET_PATH, { websocket: true }, (socket, request) => {
    const { after } = eventsQuerySchema.parse(request.query);
    const send = (event: unknown) => {
      if (socket.readyState === SOCKET_OPEN) socket.send(JSON.stringify(event));
    };
    for (const event of store.readAfter(after)) send(event);
    const unsubscribe = store.subscribe(send);
    socket.on('close', unsubscribe);
    socket.on('error', unsubscribe);
  });

  if (existsSync(config.webDistDirectory)) {
    await server.register(fastifyStatic, { root: config.webDistDirectory });
    server.setNotFoundHandler((request, reply) => {
      const isPage =
        request.method === 'GET' &&
        !request.url.startsWith(`${API_PREFIX}/`) &&
        !request.url.startsWith('/assets/');
      if (!isPage) {
        return refuse(reply, 404, 'not_found', 'There is nothing at this address.');
      }
      return reply.sendFile('index.html');
    });
  }

  return server;
}

export function webBuildIdOf(webDistDirectory: string): string | null {
  const entry = join(webDistDirectory, 'index.html');
  if (!existsSync(entry)) return null;
  return createHash('sha256')
    .update(readFileSync(entry))
    .digest('hex')
    .slice(0, WEB_BUILD_ID_LENGTH);
}

function headerOf(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function textOfHeader(value: string | undefined): string | null {
  if (value === undefined || value.trim() === '') return null;
  return Buffer.from(value, 'latin1').toString('utf8').slice(0, HOOK_HEADER_LENGTH);
}

function processOfHook(headers: Record<string, string | string[] | undefined>): ProcessOfHook {
  return {
    pid: pidOf(headerOf(headers[OBSERVATION_PID_HEADER])),
    configDirectory: textOfHeader(headerOf(headers[OBSERVATION_CONFIG_DIRECTORY_HEADER])),
    termProgram: textOfHeader(headerOf(headers[OBSERVATION_TERM_PROGRAM_HEADER])),
  };
}

function pidOf(value: string | undefined): number | null {
  const pid = Number(value);
  return Number.isSafeInteger(pid) && pid > 1 ? pid : null;
}

function statusOf(error: unknown): number {
  const status =
    typeof error === 'object' && error !== null && 'statusCode' in error ? error.statusCode : 0;
  return typeof status === 'number' ? status : 0;
}

function refuse(reply: FastifyReply, status: number, error: string, message: string): FastifyReply {
  const body: ErrorResponse = { error, message };
  return reply.code(status).send(body);
}
