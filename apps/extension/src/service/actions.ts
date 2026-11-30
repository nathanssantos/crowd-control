import {
  type AccountChangedBody,
  ASSISTANT_COMMANDS_ROUTE,
  ASSISTANT_DICTATE_ROUTE,
  ASSISTANT_CONVERSATION_ROUTE,
  ASSISTANT_OF_WINDOW_ROUTE,
  ASSISTANT_WINDOW_FACE_ROUTE,
  ASSISTANT_WINDOW_ROUTE,
  type AssistantSettingsPatch,
  type Feature,
  type CommandResultBody,
  type HandOver,
  handOverSchema,
  OPEN_IN_CLAUDE_CODE_ROUTE,
  type PersonaView,
  personaViewSchema,
  type RestoredPersona,
  restoredPersonaSchema,
  type TalkAction,
  type AccountSwitching,
  type CloseTerminalBody,
  loopResponseSchema,
  type LoopLedger,
  type LoopsResponse,
  loopsResponseSchema,
  type OpenedTerminal,
  openedTerminalSchema,
  type SetupResponse,
  setupResponseSchema,
} from '@crowd-control/protocol';
import type { ConnectionState } from './supervisor.ts';
import {
  askService,
  type Fetcher,
  postForStatus,
  postToService,
  type ServiceAddress,
} from './service-client.ts';

const CLAIMED = 204;
const ROUTE_PREFIX_LENGTH = '/api'.length;

function underApi(route: string): string {
  return route.slice(ROUTE_PREFIX_LENGTH);
}

export interface ServiceActions {
  dismiss: (key: string) => Promise<void>;
  restore: (key: string) => Promise<void>;
  setAlerts: (enabled: boolean) => Promise<void>;
  setFeature: (feature: Feature, on: boolean) => Promise<void>;
  setSwitching: (switching: AccountSwitching) => Promise<void>;
  registerProject: (path: string, name: string) => Promise<void>;
  orderAccounts: (accountIds: string[]) => Promise<void>;
  setAccountEnabled: (accountId: string, enabled: boolean) => Promise<void>;
  reportAccountChange: (sessionId: string, change: AccountChangedBody) => Promise<void>;
  loops: (projectId: string) => Promise<LoopsResponse>;
  ledger: (projectId: string, scope: string) => Promise<LoopLedger>;
  checkSetup: (projectId: string) => Promise<SetupResponse>;
  terminalOpening: (terminalId: string) => Promise<OpenedTerminal>;
  terminalClosed: (terminalId: string, body: CloseTerminalBody) => Promise<void>;
  assistantTalk: (action: TalkAction) => Promise<void>;
  assistantStop: (folder?: string | null) => Promise<void>;
  assistantPersona: () => Promise<PersonaView>;
  restoreAssistantPersona: () => Promise<RestoredPersona>;
  setAssistant: (patch: AssistantSettingsPatch) => Promise<void>;
  dictate: (sessionId: string, action: TalkAction) => Promise<void>;
  showAssistantWindow: (visible: boolean) => Promise<void>;
  windowAssistant: (folders: string[], windowId: string) => Promise<void>;
  placeWindowFace: (folder: string) => Promise<void>;
  openInClaudeCode: () => Promise<HandOver>;
  talkThroughAssistant: (sessionId: string) => Promise<void>;
  claimCommand: (commandId: string, windowId: string) => Promise<boolean>;
  finishCommand: (commandId: string, body: CommandResultBody) => Promise<void>;
}

function ofProject(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}`;
}

interface ServiceCalls {
  post: (path: string, body: unknown) => Promise<void>;
  ask: (path: string, method: 'GET' | 'POST') => Promise<unknown>;
  statusOf: (path: string, body: unknown) => Promise<number>;
}

function callsTo(address: ServiceAddress, fetcher: Fetcher): ServiceCalls {
  return {
    post: (path, body) => postToService({ address, path, body, fetcher }),
    ask: (path, method) => askService({ address, path, method, fetcher }),
    statusOf: (path, body) => postForStatus({ address, path, body, fetcher }),
  };
}

type WorkspaceActions = Pick<
  ServiceActions,
  | 'dismiss'
  | 'restore'
  | 'setAlerts'
  | 'setFeature'
  | 'setSwitching'
  | 'registerProject'
  | 'orderAccounts'
  | 'setAccountEnabled'
  | 'reportAccountChange'
  | 'terminalOpening'
  | 'terminalClosed'
>;

function workspaceActions({ post, ask }: ServiceCalls): WorkspaceActions {
  return {
    dismiss: (key) => post('/waiting/dismiss', { key }),
    restore: (key) => post('/waiting/restore', { key }),
    setAlerts: (enabled) => post('/settings', { alertsEnabled: enabled }),
    setFeature: (feature, on) => post('/settings', { features: { [feature]: on } }),
    setSwitching: (switching) => post('/settings', { accountSwitching: switching }),
    registerProject: (path, name) => post('/projects', { path, name }),
    orderAccounts: (accountIds) => post('/accounts/order', { accountIds }),
    setAccountEnabled: (accountId, enabled) =>
      post(`/accounts/${encodeURIComponent(accountId)}`, { enabled }),
    reportAccountChange: (sessionId, change) =>
      post(`/terminal-sessions/${encodeURIComponent(sessionId)}/account-changed`, change),
    terminalOpening: async (terminalId) =>
      openedTerminalSchema.parse(await ask(`/terminals/${encodeURIComponent(terminalId)}`, 'GET')),
    terminalClosed: (terminalId, body) =>
      post(`/terminals/${encodeURIComponent(terminalId)}/closed`, body),
  };
}

type ProjectActions = Pick<ServiceActions, 'loops' | 'ledger' | 'checkSetup'>;

function projectActions({ ask }: ServiceCalls): ProjectActions {
  return {
    loops: async (projectId) =>
      loopsResponseSchema.parse(await ask(`${ofProject(projectId)}/loops`, 'GET')),
    ledger: async (projectId, scope) =>
      loopResponseSchema.parse(
        await ask(`${ofProject(projectId)}/loops/${encodeURIComponent(scope)}`, 'GET'),
      ).ledger,
    checkSetup: async (projectId) =>
      setupResponseSchema.parse(await ask(`${ofProject(projectId)}/setup-check`, 'POST')),
  };
}

type AssistantActions = Omit<ServiceActions, keyof WorkspaceActions | keyof ProjectActions>;

function assistantActions({ post, ask, statusOf }: ServiceCalls): AssistantActions {
  const commandPath = (commandId: string) =>
    `${underApi(ASSISTANT_COMMANDS_ROUTE)}/${encodeURIComponent(commandId)}`;
  return {
    assistantTalk: (action) => post('/assistant/talk', { action }),
    assistantStop: (folder) =>
      post('/assistant/stop', folder === undefined || folder === null ? {} : { folder }),
    assistantPersona: async () => personaViewSchema.parse(await ask('/assistant/persona', 'GET')),
    restoreAssistantPersona: async () =>
      restoredPersonaSchema.parse(await ask('/assistant/persona/restore', 'POST')),
    setAssistant: (patch) => post('/settings', { assistant: patch }),
    dictate: (sessionId, action) => post(underApi(ASSISTANT_DICTATE_ROUTE), { sessionId, action }),
    showAssistantWindow: (visible) => post(underApi(ASSISTANT_WINDOW_ROUTE), { visible }),
    windowAssistant: (folders, windowId) =>
      post(underApi(ASSISTANT_OF_WINDOW_ROUTE), { folders, windowId }),
    placeWindowFace: (folder) => post(underApi(ASSISTANT_WINDOW_FACE_ROUTE), { folder }),
    talkThroughAssistant: (sessionId) =>
      post(underApi(ASSISTANT_CONVERSATION_ROUTE), { project: { sessionId } }),
    openInClaudeCode: async () =>
      handOverSchema.parse(await ask(underApi(OPEN_IN_CLAUDE_CODE_ROUTE), 'POST')),
    claimCommand: async (commandId, windowId) =>
      (await statusOf(`${commandPath(commandId)}/claim`, { windowId })) === CLAIMED,
    finishCommand: (commandId, body) => post(`${commandPath(commandId)}/result`, body),
  };
}

export function serviceActions(address: ServiceAddress, fetcher: Fetcher): ServiceActions {
  const calls = callsTo(address, fetcher);
  return { ...workspaceActions(calls), ...projectActions(calls), ...assistantActions(calls) };
}

export function addressWhenConnected(connection: ConnectionState): ServiceAddress | null {
  return connection.kind === 'connected' ? connection.service.address : null;
}
