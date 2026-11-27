import type { WorkspaceState } from '@crowd-control/core';
import {
  accountResponseSchema,
  accountSchema,
  adapterPreviewSchema,
  adapterResponseSchema,
  adapterWrittenSchema,
  API_PREFIX,
  connectionsResponseSchema,
  directoryListingSchema,
  errorResponseSchema,
  type EventEnvelope,
  EVENTS_SOCKET_PATH,
  EVENTS_TICKET_PARAMETER,
  eventsTicketSchema,
  loopResponseSchema,
  loopsResponseSchema,
  machineCheckSchema,
  observationStatusSchema,
  openedTerminalSchema,
  orderAccountsBodySchema,
  parseEnvelope,
  projectSchema,
  serverInfoSchema,
  setupDetailsResponseSchema,
  setupResponseSchema,
  TOKEN_HEADER,
  workspaceSettingsSchema,
} from '@crowd-control/protocol';
import { z } from 'zod';
import type { ApiClient, EventStream, EventStreamHandlers } from './client.ts';
import { ApiError } from './errors.ts';

const registeredProjectSchema = z.object({ project: projectSchema });
const savedAccountSchema = z.object({ account: accountSchema });
const settingsResponseSchema = z.object({ settings: workspaceSettingsSchema });

export interface HttpClientOptions {
  onUnauthorized: () => void;
  token?: string | null;
}

const EVENTS_TICKET_PATH = '/events/ticket';

export function createHttpClient({ onUnauthorized, token = null }: HttpClientOptions): ApiClient {
  const authorization: Record<string, string> =
    token === null ? {} : { [TOKEN_HEADER]: `Bearer ${token}` };

  async function send(path: string, init: RequestInit): Promise<Response> {
    const response = await fetch(`${API_PREFIX}${path}`, {
      ...init,
      headers: { ...authorization, ...(init.headers as Record<string, string> | undefined) },
      credentials: 'same-origin',
    });
    if (response.ok) return response;
    const failure = await failureOf(response);
    if (failure.status === 401) onUnauthorized();
    throw failure;
  }

  async function getJson(path: string): Promise<unknown> {
    const response = await send(path, { method: 'GET', headers: { Accept: 'application/json' } });
    return response.json();
  }

  async function post(path: string, body?: unknown): Promise<Response> {
    if (body === undefined) return send(path, { method: 'POST' });
    return send(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
  }

  async function answerTo(path: string, body?: unknown): Promise<unknown> {
    return (await post(path, body)).json();
  }

  function projectPath(projectId: string): string {
    return `/projects/${encodeURIComponent(projectId)}`;
  }

  function loopPath(projectId: string, scope: string): string {
    return `${projectPath(projectId)}/loops/${encodeURIComponent(scope)}`;
  }

  async function ledgerAfter(path: string, body?: unknown) {
    return loopResponseSchema.parse(await answerTo(path, body)).ledger;
  }

  return {
    info: async () => serverInfoSchema.parse(await getJson('/info')),
    workspace: async () => (await getJson('/workspace')) as WorkspaceState,
    directories: async (path) => {
      const query = path === null ? '' : `?path=${encodeURIComponent(path)}`;
      return directoryListingSchema.parse(await getJson(`/directories${query}`));
    },
    registerProject: async (body) =>
      registeredProjectSchema.parse(await answerTo('/projects', body)).project,
    addAccount: async (label) =>
      accountResponseSchema.parse(await answerTo('/accounts', { label })),
    updateAccount: async (accountId, body) =>
      savedAccountSchema.parse(await answerTo(`/accounts/${encodeURIComponent(accountId)}`, body))
        .account,
    orderAccounts: async (accountIds) =>
      orderAccountsBodySchema.parse(await answerTo('/accounts/order', { accountIds })).accountIds,
    checkAccount: async (accountId) =>
      accountResponseSchema.parse(
        await answerTo(`/accounts/${encodeURIComponent(accountId)}/check`),
      ),
    removeAccount: async (accountId) => {
      await send(`/accounts/${encodeURIComponent(accountId)}`, { method: 'DELETE' });
    },
    loops: async (projectId) =>
      loopsResponseSchema.parse(await getJson(`${projectPath(projectId)}/loops`)),
    loop: async (projectId, scope) =>
      loopResponseSchema.parse(await getJson(loopPath(projectId, scope))).ledger,
    markLoopItem: async (projectId, scope, itemNumber, state) =>
      ledgerAfter(`${loopPath(projectId, scope)}/items/${encodeURIComponent(itemNumber)}`, {
        state,
      }),
    setLoopStatus: async (projectId, scope, status) =>
      ledgerAfter(`${loopPath(projectId, scope)}/status`, { status }),
    pauseLoop: async (projectId, scope, question) =>
      ledgerAfter(`${loopPath(projectId, scope)}/pause`, { question }),
    resumeLoop: async (projectId, scope) => ledgerAfter(`${loopPath(projectId, scope)}/resume`),
    setLoopMode: async (projectId, scope, mode) =>
      ledgerAfter(`${loopPath(projectId, scope)}/mode`, { mode }),
    adapter: async (projectId) =>
      adapterResponseSchema.parse(await getJson(`${projectPath(projectId)}/adapter`)),
    previewAdapter: async (projectId, values) =>
      adapterPreviewSchema.parse(
        await answerTo(`${projectPath(projectId)}/adapter/preview`, { values }),
      ),
    writeAdapter: async (projectId, body) =>
      adapterWrittenSchema.parse(await answerTo(`${projectPath(projectId)}/adapter`, body)),
    checkSetup: async (projectId) =>
      setupResponseSchema.parse(await answerTo(`${projectPath(projectId)}/setup-check`)),
    setupDetails: async (projectId) =>
      setupDetailsResponseSchema.parse(await getJson(`${projectPath(projectId)}/setup`)),
    saveSetupKey: async (projectId, name, body) => {
      await post(`${projectPath(projectId)}/setup/keys/${encodeURIComponent(name)}`, body);
    },
    saveSetupIdentity: async (projectId, body) => {
      await post(`${projectPath(projectId)}/setup/identity`, body);
    },
    decideSetupNote: async (projectId, body) => {
      await post(`${projectPath(projectId)}/setup/notes`, body);
    },
    connections: async (projectId) =>
      connectionsResponseSchema.parse(await getJson(`${projectPath(projectId)}/connections`)),
    checkConnections: async (projectId) =>
      connectionsResponseSchema.parse(
        await answerTo(`${projectPath(projectId)}/connections/check`),
      ),
    checkMachine: async () => machineCheckSchema.parse(await answerTo('/machine-check')),
    choosePython: async (path) =>
      settingsResponseSchema.parse(await answerTo('/machine/python', { path })).settings,
    chooseProjectsFolder: async (path) =>
      settingsResponseSchema.parse(await answerTo('/machine/projects-folder', { path })).settings,
    openTerminal: async (purpose) =>
      openedTerminalSchema.parse(await answerTo('/terminals', { purpose })),
    updateSettings: async (body) =>
      settingsResponseSchema.parse(await answerTo('/settings', body)).settings,
    testAlert: async () => {
      await post('/alerts/test');
    },
    observation: async () => observationStatusSchema.parse(await getJson('/observation')),
    installObservation: async (fingerprint) =>
      observationStatusSchema.parse(await answerTo('/observation/install', { fingerprint })),
    uninstallObservation: async (fingerprint) =>
      observationStatusSchema.parse(await answerTo('/observation/uninstall', { fingerprint })),
    openEvents: (after, handlers) =>
      token === null
        ? openEventSocket(after, handlers, null)
        : openTicketedSocket(
            after,
            handlers,
            async () => eventsTicketSchema.parse(await answerTo(EVENTS_TICKET_PATH)).ticket,
          ),
  };
}

function openTicketedSocket(
  after: number,
  handlers: EventStreamHandlers,
  ticket: () => Promise<string>,
): EventStream {
  let closed = false;
  let stream: EventStream | null = null;
  ticket().then(
    (granted) => {
      if (!closed) stream = openEventSocket(after, handlers, granted);
    },
    () => {
      if (!closed) handlers.onClose();
    },
  );
  return {
    close: () => {
      closed = true;
      stream?.close();
    },
  };
}

async function failureOf(response: Response): Promise<ApiError> {
  const body: unknown = await response.json().catch(() => null);
  const parsed = errorResponseSchema.safeParse(body);
  if (parsed.success) return new ApiError(response.status, parsed.data.error, parsed.data.message);
  return new ApiError(response.status, 'unknown', response.statusText);
}

function knownEnvelope(raw: unknown): EventEnvelope[] {
  try {
    return [parseEnvelope(raw)];
  } catch (error) {
    console.warn('event dropped: it does not match the protocol', error);
    return [];
  }
}

function openEventSocket(
  after: number,
  handlers: EventStreamHandlers,
  ticket: string | null,
): EventStream {
  const scheme = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ticketed =
    ticket === null ? '' : `&${EVENTS_TICKET_PARAMETER}=${encodeURIComponent(ticket)}`;
  const socket = new WebSocket(
    `${scheme}//${window.location.host}${EVENTS_SOCKET_PATH}?after=${String(after)}${ticketed}`,
  );
  socket.addEventListener('open', handlers.onOpen);
  socket.addEventListener('close', handlers.onClose);
  socket.addEventListener('message', (message: MessageEvent<unknown>) => {
    if (typeof message.data !== 'string') return;
    for (const event of knownEnvelope(parseJson(message.data))) handlers.onEvent(event);
  });
  return {
    close: () => {
      socket.close();
    },
  };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
