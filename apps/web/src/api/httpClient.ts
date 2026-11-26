import type { Timings, WorkspaceState } from '@crowd-control/core';
import {
  accountResponseSchema,
  accountSchema,
  adoptConversationResponseSchema,
  API_PREFIX,
  connectionsResponseSchema,
  boardRulesResponseSchema,
  conversationListSchema,
  createRequestResponseSchema,
  deliveriesResponseSchema,
  directoryListingSchema,
  errorResponseSchema,
  type EventEnvelope,
  EVENTS_SOCKET_PATH,
  LIVE_QUERY_PARAMETER,
  liveFrameSchema,
  loopResponseSchema,
  loopsResponseSchema,
  machineCheckSchema,
  openedTerminalSchema,
  moveCheckSchema,
  moveOutcomeSchema,
  orderAccountsBodySchema,
  parseEnvelope,
  pendingSchema,
  projectSchema,
  serverInfoSchema,
  setupDetailsResponseSchema,
  setupResponseSchema,
  skillsResponseSchema,
  terminalOpeningsSchema,
  workActionsResponseSchema,
  permissionPolicySchema,
  adapterPreviewSchema,
  adapterResponseSchema,
  adapterWrittenSchema,
  workItemHoursSchema,
  workItemResponseSchema,
  workResponseSchema,
  workspaceSettingsSchema,
} from '@crowd-control/protocol';
import { z } from 'zod';
import type { ApiClient, EventStream, EventStreamHandlers } from './client.ts';
import { ApiError } from './errors.ts';
import { createFleetClient } from './fleetClient.ts';
import { openTerminalSocket } from './terminalSocket.ts';
import { planningHttpMethods } from './planningClient.ts';

const registeredProjectSchema = z.object({ project: projectSchema });
const savedAccountSchema = z.object({ account: accountSchema });
const checkedPendingsSchema = z.object({ pendings: z.array(pendingSchema) });
const sessionEventsSchema = z.object({ events: z.array(z.unknown()) });
const settingsResponseSchema = z.object({ settings: workspaceSettingsSchema });
const LIVE_FRAME_MARK = 'live';

export interface HttpClientOptions {
  onUnauthorized: () => void;
}

export function createHttpClient({ onUnauthorized }: HttpClientOptions): ApiClient {
  async function send(path: string, init: RequestInit): Promise<Response> {
    const response = await fetch(`${API_PREFIX}${path}`, { ...init, credentials: 'same-origin' });
    if (response.ok) return response;
    const failure = await failureOf(response);
    if (failure.status === 401) onUnauthorized();
    throw failure;
  }

  async function getJson(path: string): Promise<unknown> {
    const response = await send(path, { method: 'GET', headers: { Accept: 'application/json' } });
    return response.json();
  }

  function projectPath(projectId: string): string {
    return `/projects/${encodeURIComponent(projectId)}`;
  }

  function loopPath(projectId: string, scope: string): string {
    return `${projectPath(projectId)}/loops/${encodeURIComponent(scope)}`;
  }

  function cardPath(projectId: string, key: string): string {
    return `${projectPath(projectId)}/work/items/${encodeURIComponent(key)}`;
  }

  async function post(path: string, body?: unknown): Promise<Response> {
    if (body === undefined) return send(path, { method: 'POST' });
    return send(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
  }

  return {
    fleet: createFleetClient({ getJson, post }),
    ...planningHttpMethods({
      getJson,
      postJson: async (path, body) => {
        const answer: unknown = await (await post(path, body)).json();
        return answer;
      },
    }),
    info: async () => serverInfoSchema.parse(await getJson('/info')),
    workspace: async () => (await getJson('/workspace')) as WorkspaceState,
    sessionEvents: async (sessionId) => {
      const { events } = sessionEventsSchema.parse(
        await getJson(`/sessions/${encodeURIComponent(sessionId)}/events`),
      );
      return events.flatMap(knownEnvelope);
    },
    directories: async (path) => {
      const query = path === null ? '' : `?path=${encodeURIComponent(path)}`;
      return directoryListingSchema.parse(await getJson(`/directories${query}`));
    },
    registerProject: async (body) => {
      const response = await post('/projects', body);
      return registeredProjectSchema.parse(await response.json()).project;
    },
    removeProject: async (projectId) => {
      await send(projectPath(projectId), { method: 'DELETE' });
    },
    conversations: async (projectId) =>
      conversationListSchema.parse(await getJson(`${projectPath(projectId)}/conversations`))
        .conversations,
    adoptConversation: async (projectId, body) => {
      const response = await post(`${projectPath(projectId)}/conversations/adopt`, body);
      return adoptConversationResponseSchema.parse(await response.json());
    },
    addAccount: async (label) => {
      const response = await post('/accounts', { label });
      return accountResponseSchema.parse(await response.json());
    },
    updateAccount: async (accountId, body) => {
      const response = await post(`/accounts/${encodeURIComponent(accountId)}`, body);
      return savedAccountSchema.parse(await response.json()).account;
    },
    orderAccounts: async (accountIds) => {
      const response = await post('/accounts/order', { accountIds });
      return orderAccountsBodySchema.parse(await response.json()).accountIds;
    },
    checkAccount: async (accountId) => {
      const response = await post(`/accounts/${encodeURIComponent(accountId)}/check`);
      return accountResponseSchema.parse(await response.json());
    },
    removeAccount: async (accountId) => {
      await send(`/accounts/${encodeURIComponent(accountId)}`, { method: 'DELETE' });
    },
    loops: async (projectId) =>
      loopsResponseSchema.parse(await getJson(`${projectPath(projectId)}/loops`)),
    loop: async (projectId, scope) =>
      loopResponseSchema.parse(
        await getJson(`${projectPath(projectId)}/loops/${encodeURIComponent(scope)}`),
      ).ledger,
    markLoopItem: async (projectId, scope, itemNumber, state) => {
      const response = await post(
        `${projectPath(projectId)}/loops/${encodeURIComponent(scope)}/items/${encodeURIComponent(itemNumber)}`,
        { state },
      );
      return loopResponseSchema.parse(await response.json()).ledger;
    },
    setLoopStatus: async (projectId, scope, status) => {
      const response = await post(
        `${projectPath(projectId)}/loops/${encodeURIComponent(scope)}/status`,
        { status },
      );
      return loopResponseSchema.parse(await response.json()).ledger;
    },
    pauseLoop: async (projectId, scope, question) => {
      const response = await post(`${loopPath(projectId, scope)}/pause`, { question });
      return loopResponseSchema.parse(await response.json()).ledger;
    },
    resumeLoop: async (projectId, scope) => {
      const response = await post(`${loopPath(projectId, scope)}/resume`);
      return loopResponseSchema.parse(await response.json()).ledger;
    },
    setLoopMode: async (projectId, scope, mode) => {
      const response = await post(`${loopPath(projectId, scope)}/mode`, { mode });
      return loopResponseSchema.parse(await response.json()).ledger;
    },
    timings: async (projectId) => {
      const { timings } = (await getJson(`${projectPath(projectId)}/timings`)) as {
        timings: Timings;
      };
      return timings;
    },
    skills: async (projectId) =>
      skillsResponseSchema.parse(await getJson(`${projectPath(projectId)}/skills`)).skills,
    work: async (projectId) =>
      workResponseSchema.parse(await getJson(`${projectPath(projectId)}/work`)),
    refreshWork: async (projectId) => {
      const response = await post(`${projectPath(projectId)}/work/refresh`);
      return workResponseSchema.parse(await response.json());
    },
    boardRules: async (projectId) =>
      boardRulesResponseSchema.parse(await getJson(`${projectPath(projectId)}/work/board`)),
    adapter: async (projectId) =>
      adapterResponseSchema.parse(await getJson(`${projectPath(projectId)}/adapter`)),
    previewAdapter: async (projectId, values) => {
      const response = await post(`${projectPath(projectId)}/adapter/preview`, { values });
      return adapterPreviewSchema.parse(await response.json());
    },
    writeAdapter: async (projectId, body) => {
      const response = await post(`${projectPath(projectId)}/adapter`, body);
      return adapterWrittenSchema.parse(await response.json());
    },
    permissionPolicy: async (projectId) =>
      permissionPolicySchema.parse(await getJson(`${projectPath(projectId)}/permission-policy`)),
    workActions: async (projectId) =>
      workActionsResponseSchema.parse(await getJson(`${projectPath(projectId)}/work/actions`)),
    workItem: async (projectId, key) =>
      workItemResponseSchema.parse(await getJson(cardPath(projectId, key))).item,
    workItemHours: async (projectId, key) =>
      workItemHoursSchema.parse(await getJson(`${cardPath(projectId, key)}/hours`)),
    checkCardMove: async (projectId, key, move) => {
      const response = await post(`${cardPath(projectId, key)}/move/check`, move);
      return moveCheckSchema.parse(await response.json());
    },
    moveCard: async (projectId, key, move) => {
      const response = await post(`${cardPath(projectId, key)}/move`, move);
      return moveOutcomeSchema.parse(await response.json());
    },
    deliveries: async (projectId) =>
      deliveriesResponseSchema.parse(await getJson(`${projectPath(projectId)}/deliveries`)),
    measureDeliveries: async (projectId) => {
      const response = await post(`${projectPath(projectId)}/deliveries/measure`);
      return deliveriesResponseSchema.parse(await response.json());
    },
    checkSetup: async (projectId) => {
      const response = await post(`${projectPath(projectId)}/setup-check`);
      return setupResponseSchema.parse(await response.json());
    },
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
    checkConnections: async (projectId) => {
      const response = await post(`${projectPath(projectId)}/connections/check`);
      return connectionsResponseSchema.parse(await response.json());
    },
    checkMachine: async () => {
      const response = await post('/machine-check');
      return machineCheckSchema.parse(await response.json());
    },
    choosePython: async (path) => {
      const response = await post('/machine/python', { path });
      return settingsResponseSchema.parse(await response.json()).settings;
    },
    chooseProjectsFolder: async (path) => {
      const response = await post('/machine/projects-folder', { path });
      return settingsResponseSchema.parse(await response.json()).settings;
    },
    openTerminal: async (purpose) => {
      const response = await post('/terminals', { purpose });
      return openedTerminalSchema.parse(await response.json());
    },
    terminalOpenings: async () =>
      terminalOpeningsSchema.parse(await getJson('/terminals')).openings,
    connectTerminal: openTerminalSocket,
    checkPendings: async (projectId) => {
      const response = await post(`${projectPath(projectId)}/pendings/check`);
      return checkedPendingsSchema.parse(await response.json()).pendings;
    },
    dismissWaiting: async (key) => {
      await post('/waiting/dismiss', { key });
    },
    restoreWaiting: async (key) => {
      await post('/waiting/restore', { key });
    },
    updateSettings: async (body) => {
      const response = await post('/settings', body);
      return settingsResponseSchema.parse(await response.json()).settings;
    },
    testAlert: async () => {
      await post('/alerts/test');
    },
    createRequest: async (body) => {
      const response = await post('/requests', body);
      return createRequestResponseSchema.parse(await response.json());
    },
    interruptSession: async (sessionId) => {
      await post(`/sessions/${encodeURIComponent(sessionId)}/interrupt`);
    },
    setPermissionMode: async (sessionId, mode) => {
      await post(`/sessions/${encodeURIComponent(sessionId)}/permission-mode`, { mode });
    },
    resolveAttention: async (attentionId, body) => {
      await post(`/attention/${encodeURIComponent(attentionId)}/resolve`, body);
    },
    attachmentUrl: (attachmentId) =>
      `${API_PREFIX}/attachments/${encodeURIComponent(attachmentId)}`,
    openEvents: openEventSocket,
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

function openEventSocket(after: number, handlers: EventStreamHandlers): EventStream {
  const scheme = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const socket = new WebSocket(
    `${scheme}//${window.location.host}${EVENTS_SOCKET_PATH}?after=${after}&${LIVE_QUERY_PARAMETER}=1`,
  );
  socket.addEventListener('open', handlers.onOpen);
  socket.addEventListener('close', handlers.onClose);
  socket.addEventListener('message', (message: MessageEvent<unknown>) => {
    if (typeof message.data !== 'string') return;
    const frame = parseJson(message.data);
    if (isLiveFrame(frame)) {
      const live = liveFrameSchema.safeParse(frame);
      if (live.success) handlers.onLive(live.data);
      else console.warn('live frame dropped: it does not match the protocol', live.error);
      return;
    }
    for (const event of knownEnvelope(frame)) handlers.onEvent(event);
  });
  return {
    close: () => {
      socket.close();
    },
  };
}

function isLiveFrame(frame: unknown): boolean {
  return typeof frame === 'object' && frame !== null && LIVE_FRAME_MARK in frame;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
