import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import {
  addAccountBodySchema,
  adoptConversationBodySchema,
  API_PREFIX,
  applyPruneBodySchema,
  changeObservationBodySchema,
  DELIVERED_FILE_ROUTE,
  createRequestBodySchema,
  type ErrorResponse,
  EVENTS_SOCKET_PATH,
  LIVE_QUERY_PARAMETER,
  markLoopItemBodySchema,
  OBSERVATION_PID_HEADER,
  OBSERVATION_ROUTE,
  OBSERVATION_SECRET_HEADER,
  openSessionBodySchema,
  orderAccountsBodySchema,
  pauseLoopBodySchema,
  PROTOCOL_VERSION,
  registerProjectBodySchema,
  resolveAttentionBodySchema,
  type ServerInfo,
  SESSION_COOKIE,
  sessionStream,
  setEngineBodySchema,
  setLoopModeBodySchema,
  setLoopStatusBodySchema,
  waitingItemBodySchema,
  setPermissionModeBodySchema,
  settingsBodySchema,
  updateAccountBodySchema,
} from '@crowd-control/protocol';
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import { z } from 'zod';
import { AttachmentRefused, type AttachmentStore } from './attachments.ts';
import { deliveredFileAt, dispositionOf, SANDBOX_POLICY } from './delivered-files.ts';
import type { DaemonConfig } from './config.ts';
import { listDirectory, NotADirectory } from './directories.ts';
import type { EventStore } from './event-store.ts';
import { readHeavyWork } from './project-config.ts';
import type { FleetServices } from './fleet/fleet-services.ts';
import { PruneRefused, WorktreesFailed } from './fleet/worktrees.ts';
import type { LiveBroadcast } from './live-broadcast.ts';
import {
  LoopBridgeFailed,
  LoopChangeRefused,
  LoopNotFound,
  type LoopReader,
  LoopSkillMissing,
} from './loops.ts';
import { ObservationRefused } from './observation/hook-installer.ts';
import type { PendingWatcher } from './pending-watcher.ts';
import type { AccessPolicy } from './security.ts';
import { NotFound, Refused, type SessionManager } from './session-manager.ts';
import { type SetupCheck, SetupCheckFailed } from './setup-check.ts';
import { registerSetupRoutes } from './setup-routes.ts';
import type { SetupServices } from './setup-services.ts';
import { listSkills } from './skills-catalog.ts';
import { WorkCollectionFailed, type WorkReader } from './work.ts';
import { registerOfficeRoutes } from './office-routes.ts';
import { registerWorkRoutes } from './work-routes.ts';
import { type PlanningRoutesDependencies, registerPlanningRoutes } from './planning-routes.ts';

const REQUEST_BODY_LIMIT = 120 * 1024 * 1024; // 120 MB
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365; // 1 year
const AUTH_PATH = '/auth';
const SOCKET_OPEN = 1;
const WEB_BUILD_ID_LENGTH = 16;
const OBSERVATION_BODY_LIMIT = 16 * 1024 * 1024; // 16 MB

const afterQuerySchema = z.object({ after: z.coerce.number().int().nonnegative().default(0) });
const eventsQuerySchema = afterQuerySchema.extend({
  [LIVE_QUERY_PARAMETER]: z.literal('1').optional(),
});
const directoryQuerySchema = z.object({ path: z.string().optional() });
const authQuerySchema = z.object({ token: z.string().optional() });

export interface ServerDependencies {
  config: DaemonConfig;
  access: AccessPolicy;
  store: EventStore;
  manager: SessionManager;
  attachments: AttachmentStore;
  live: LiveBroadcast;
  loops: LoopReader;
  work: WorkReader;
  setup: SetupCheck;
  setupServices?: SetupServices;
  pendings: Pick<PendingWatcher, 'check'>;
  fleet: FleetServices;
  planning?: Pick<PlanningRoutesDependencies, 'connectors' | 'now' | 'runtime'>;
}

export async function buildServer(dependencies: ServerDependencies): Promise<FastifyInstance> {
  const { config, access, store, manager, attachments, live, loops, work, setup, pendings } =
    dependencies;
  const { terminals, hooks, holdsHookSecret, worktrees } = dependencies.fleet;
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
    if (!access.holdsToken(request.cookies[SESSION_COOKIE])) {
      return refuse(
        reply,
        401,
        'not_signed_in',
        'Open the link the service printed when it started.',
      );
    }
    const isSocketUpgrade = request.headers.upgrade?.toLowerCase() === 'websocket';
    if (
      access.needsOrigin(request.method, isSocketUpgrade) &&
      !access.isTrustedOrigin(request.headers.origin)
    ) {
      return refuse(reply, 403, 'untrusted_origin', 'This request did not come from the panel.');
    }
  });

  server.setErrorHandler((error, _request, reply) => {
    if (
      error instanceof NotFound ||
      error instanceof LoopNotFound ||
      error instanceof LoopSkillMissing
    ) {
      return refuse(reply, 404, 'not_found', error.message);
    }
    if (
      error instanceof LoopBridgeFailed ||
      error instanceof WorkCollectionFailed ||
      error instanceof SetupCheckFailed ||
      error instanceof WorktreesFailed
    ) {
      return refuse(reply, 502, 'failed', error.message);
    }
    if (
      error instanceof Refused ||
      error instanceof AttachmentRefused ||
      error instanceof NotADirectory ||
      error instanceof LoopChangeRefused ||
      error instanceof ObservationRefused ||
      error instanceof PruneRefused ||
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
    terminals.receive(request.body, pidOf(headerOf(request.headers[OBSERVATION_PID_HEADER])));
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
    claudeCodeVersion: manager.claudeCodeVersion(),
    lastEventId: store.lastEventId(),
    webBuildId: webBuildIdOf(config.webDistDirectory),
  }));

  server.get(`${API_PREFIX}/workspace`, () => manager.snapshot());

  server.get<{ Params: { sessionId: string } }>(
    `${API_PREFIX}/sessions/:sessionId/events`,
    (request) => {
      const { after } = afterQuerySchema.parse(request.query);
      return { events: store.readStream(sessionStream(request.params.sessionId), after) };
    },
  );

  server.get(`${API_PREFIX}/directories`, (request) =>
    listDirectory(
      directoryQuerySchema.parse(request.query).path,
      manager.snapshot().settings.projectsFolder ?? config.browseRoot,
    ),
  );

  server.get<{ Params: { attachmentId: string } }>(
    `${API_PREFIX}/attachments/:attachmentId`,
    async (request, reply) => {
      const found = attachments.read(request.params.attachmentId);
      if (!found) throw new NotFound(`attachment ${request.params.attachmentId}`);
      return reply
        .header('content-type', found.attachment.mediaType)
        .header('cache-control', 'private, max-age=31536000, immutable')
        .header('x-content-type-options', 'nosniff')
        .send(found.bytes);
    },
  );

  server.get<{ Params: { projectId: string } }>(
    `${API_PREFIX}/projects/:projectId/timings`,
    (request) => ({ timings: manager.timingsOf(request.params.projectId) }),
  );

  server.get<{ Params: { toolUseId: string } }>(
    `${DELIVERED_FILE_ROUTE}/:toolUseId`,
    async (request, reply) => {
      const handed = manager.handedOverFile(request.params.toolUseId);
      const file = handed
        ? deliveredFileAt(handed.projectPath, handed.path, [config.dataDirectory])
        : null;
      if (!file) throw new NotFound(`delivered file ${request.params.toolUseId}`);
      if (file.sandboxed) void reply.header('content-security-policy', SANDBOX_POLICY);
      return reply
        .header('content-type', file.mediaType)
        .header('content-length', file.size)
        .header('content-disposition', dispositionOf(file))
        .header('cache-control', 'no-store')
        .header('x-content-type-options', 'nosniff')
        .send(createReadStream(file.path));
    },
  );

  server.post(`${API_PREFIX}/projects`, (request) => {
    const body = registerProjectBodySchema.parse(request.body);
    return { project: manager.registerProject(body.path, body.name) };
  });

  server.delete<{ Params: { projectId: string } }>(
    `${API_PREFIX}/projects/:projectId`,
    async (request, reply) => {
      manager.removeProject(request.params.projectId);
      return reply.code(204).send();
    },
  );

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

  server.post(`${API_PREFIX}/settings`, (request) => ({
    settings: manager.updateSettings(settingsBodySchema.parse(request.body)),
  }));

  server.post(`${API_PREFIX}/alerts/test`, async (_request, reply) => {
    manager.testAlert();
    return reply.code(204).send();
  });

  server.get<{ Params: { projectId: string } }>(
    `${API_PREFIX}/projects/:projectId/skills`,
    (request) => ({
      skills: listSkills(
        manager.projectPath(request.params.projectId),
        config.personalSkillsDirectory,
      ),
    }),
  );

  server.post<{ Params: { projectId: string } }>(
    `${API_PREFIX}/projects/:projectId/setup-check`,
    (request) => setup.check(manager.projectPath(request.params.projectId)),
  );

  server.post<{ Params: { projectId: string } }>(
    `${API_PREFIX}/projects/:projectId/pendings/check`,
    async (request) => {
      manager.projectPath(request.params.projectId);
      return { pendings: await pendings.check(request.params.projectId, { collect: true }) };
    },
  );

  server.get<{ Params: { projectId: string } }>(
    `${API_PREFIX}/projects/:projectId/work`,
    (request) => work.latest(manager.projectPath(request.params.projectId)),
  );

  server.post<{ Params: { projectId: string } }>(
    `${API_PREFIX}/projects/:projectId/work/refresh`,
    (request) => work.refresh(manager.projectPath(request.params.projectId)),
  );

  registerWorkRoutes(server, { config, work, manager });
  registerOfficeRoutes(server, { config, manager });
  registerPlanningRoutes(server, { config, work, manager, store, ...dependencies.planning });

  server.get<{ Params: { projectId: string } }>(
    `${API_PREFIX}/projects/:projectId/loops`,
    (request) => loops.list(manager.projectPath(request.params.projectId)),
  );

  server.get<{ Params: { projectId: string; scope: string } }>(
    `${API_PREFIX}/projects/:projectId/loops/:scope`,
    async (request) => ({
      ledger: await loops.read(manager.projectPath(request.params.projectId), request.params.scope),
    }),
  );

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

  server.post<{ Params: { projectId: string; scope: string } }>(
    `${API_PREFIX}/projects/:projectId/loops/:scope/status`,
    async (request) => {
      const { projectId, scope } = request.params;
      const { status } = setLoopStatusBodySchema.parse(request.body);
      const ledger = await loops.setStatus(manager.projectPath(projectId), scope, status);
      await pendings.check(projectId, { collect: false });
      return { ledger };
    },
  );

  server.post<{ Params: { projectId: string; scope: string } }>(
    `${API_PREFIX}/projects/:projectId/loops/:scope/pause`,
    async (request) => ({
      ledger: await loops.pause(
        manager.projectPath(request.params.projectId),
        request.params.scope,
        pauseLoopBodySchema.parse(request.body).question,
      ),
    }),
  );

  server.post<{ Params: { projectId: string; scope: string } }>(
    `${API_PREFIX}/projects/:projectId/loops/:scope/resume`,
    async (request) => ({
      ledger: await loops.resume(
        manager.projectPath(request.params.projectId),
        request.params.scope,
      ),
    }),
  );

  server.post<{ Params: { projectId: string; scope: string } }>(
    `${API_PREFIX}/projects/:projectId/loops/:scope/mode`,
    async (request) => ({
      ledger: await loops.setMode(
        manager.projectPath(request.params.projectId),
        request.params.scope,
        setLoopModeBodySchema.parse(request.body).mode,
      ),
    }),
  );

  server.post(`${API_PREFIX}/waiting/dismiss`, async (request, reply) => {
    manager.dismissWaiting(waitingItemBodySchema.parse(request.body).key);
    return reply.status(204).send();
  });

  server.post(`${API_PREFIX}/waiting/restore`, async (request, reply) => {
    manager.restoreWaiting(waitingItemBodySchema.parse(request.body).key);
    return reply.status(204).send();
  });

  server.get<{ Params: { projectId: string } }>(
    `${API_PREFIX}/projects/:projectId/conversations`,
    async (request) => ({
      conversations: await manager.listConversations(request.params.projectId),
    }),
  );

  server.post<{ Params: { projectId: string } }>(
    `${API_PREFIX}/projects/:projectId/conversations/adopt`,
    async (request) => {
      const body = adoptConversationBodySchema.parse(request.body);
      const sessionId = await manager.adoptConversation(
        request.params.projectId,
        body.claudeSessionId,
        body.mode,
        body.main,
      );
      return { sessionId };
    },
  );

  server.post(`${API_PREFIX}/requests`, { bodyLimit: REQUEST_BODY_LIMIT }, (request) => {
    const body = createRequestBodySchema.parse(request.body);
    return manager.createRequest({
      projectId: body.projectId,
      text: body.text,
      target: body.target,
      priority: body.priority,
      profile: body.profile,
      effort: body.effort,
      model: body.model,
      attachments: body.attachments.map((upload) => attachments.save(upload)),
    });
  });

  server.post<{ Params: { sessionId: string } }>(
    `${API_PREFIX}/sessions/:sessionId/interrupt`,
    async (request, reply) => {
      await manager.interrupt(request.params.sessionId);
      return reply.code(204).send();
    },
  );

  server.post<{ Params: { sessionId: string } }>(
    `${API_PREFIX}/sessions/:sessionId/permission-mode`,
    async (request, reply) => {
      const { mode } = setPermissionModeBodySchema.parse(request.body);
      await manager.setPermissionMode(request.params.sessionId, mode);
      return reply.code(204).send();
    },
  );

  server.post<{ Params: { sessionId: string } }>(
    `${API_PREFIX}/sessions/:sessionId/engine`,
    async (request, reply) => {
      await manager.setEngine(request.params.sessionId, setEngineBodySchema.parse(request.body));
      return reply.code(204).send();
    },
  );

  server.post<{ Params: { attentionId: string } }>(
    `${API_PREFIX}/attention/:attentionId/resolve`,
    async (request, reply) => {
      manager.resolveAttention(
        request.params.attentionId,
        resolveAttentionBodySchema.parse(request.body),
      );
      return reply.code(204).send();
    },
  );

  server.get(`${API_PREFIX}/observation`, () => hooks.status());

  server.post(`${API_PREFIX}/observation/install`, (request) =>
    hooks.install(changeObservationBodySchema.parse(request.body).fingerprint),
  );

  server.post(`${API_PREFIX}/observation/uninstall`, (request) =>
    hooks.uninstall(changeObservationBodySchema.parse(request.body).fingerprint),
  );

  server.get<{ Params: { terminalId: string } }>(
    `${API_PREFIX}/terminal-sessions/:terminalId/events`,
    async (request) => ({ events: await manager.terminalHistory(request.params.terminalId) }),
  );

  server.post<{ Params: { sessionId: string } }>(
    `${API_PREFIX}/sessions/:sessionId/resume`,
    (request) => manager.resume(request.params.sessionId),
  );

  server.post<{ Params: { requestId: string } }>(
    `${API_PREFIX}/requests/:requestId/leave-line`,
    async (request, reply) => {
      manager.leaveLine(request.params.requestId);
      return reply.code(204).send();
    },
  );

  server.get<{ Params: { projectId: string } }>(
    `${API_PREFIX}/projects/:projectId/heavy-work`,
    (request) => readHeavyWork(manager.projectPath(request.params.projectId)),
  );

  server.get<{ Params: { projectId: string } }>(
    `${API_PREFIX}/projects/:projectId/worktrees`,
    (request) => worktrees.list(manager.projectPath(request.params.projectId)),
  );

  server.post<{ Params: { projectId: string } }>(
    `${API_PREFIX}/projects/:projectId/worktrees/prune-plan`,
    (request) => worktrees.prunePlan(manager.projectPath(request.params.projectId)),
  );

  server.post<{ Params: { projectId: string } }>(
    `${API_PREFIX}/projects/:projectId/worktrees/prune`,
    (request) =>
      worktrees.prune(
        manager.projectPath(request.params.projectId),
        applyPruneBodySchema.parse(request.body).paths,
      ),
  );

  server.post<{ Params: { projectId: string } }>(
    `${API_PREFIX}/projects/:projectId/sessions`,
    async (request) => {
      const { projectId } = request.params;
      const { worktree: path } = openSessionBodySchema.parse(request.body);
      const worktree = await worktrees.find(manager.projectPath(projectId), path);
      if (!worktree) throw new NotFound(`worktree ${path}`);
      const title = worktree.branch ?? basename(worktree.path);
      return { sessionId: manager.openSessionIn(projectId, worktree.path, title) };
    },
  );

  if (dependencies.setupServices) {
    registerSetupRoutes(server, { manager, services: dependencies.setupServices });
  }

  server.get(EVENTS_SOCKET_PATH, { websocket: true }, (socket, request) => {
    const query = eventsQuerySchema.parse(request.query);
    const send = (event: unknown) => {
      if (socket.readyState === SOCKET_OPEN) socket.send(JSON.stringify(event));
    };
    for (const event of store.readAfter(query.after)) send(event);
    const stopEvents = store.subscribe(send);
    const stopLive = query[LIVE_QUERY_PARAMETER] ? live.subscribe(send) : () => undefined;
    const unsubscribe = () => {
      stopEvents();
      stopLive();
    };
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
