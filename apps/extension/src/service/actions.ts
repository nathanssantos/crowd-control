import {
  type AccountChangedBody,
  type AssistantSettingsPatch,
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
import { askService, type Fetcher, postToService, type ServiceAddress } from './service-client.ts';

export interface ServiceActions {
  dismiss: (key: string) => Promise<void>;
  restore: (key: string) => Promise<void>;
  setAlerts: (enabled: boolean) => Promise<void>;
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
  assistantMute: (muted: boolean) => Promise<void>;
  assistantStop: () => Promise<void>;
  assistantPersona: () => Promise<PersonaView>;
  restoreAssistantPersona: () => Promise<RestoredPersona>;
  setAssistant: (patch: AssistantSettingsPatch) => Promise<void>;
}

function ofProject(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}`;
}

export function serviceActions(address: ServiceAddress, fetcher: Fetcher): ServiceActions {
  return {
    dismiss: (key) => postToService(address, '/waiting/dismiss', { key }, fetcher),
    restore: (key) => postToService(address, '/waiting/restore', { key }, fetcher),
    setAlerts: (enabled) =>
      postToService(address, '/settings', { alertsEnabled: enabled }, fetcher),
    setSwitching: (switching) =>
      postToService(address, '/settings', { accountSwitching: switching }, fetcher),
    registerProject: (path, name) => postToService(address, '/projects', { path, name }, fetcher),
    orderAccounts: (accountIds) =>
      postToService(address, '/accounts/order', { accountIds }, fetcher),
    setAccountEnabled: (accountId, enabled) =>
      postToService(address, `/accounts/${encodeURIComponent(accountId)}`, { enabled }, fetcher),
    reportAccountChange: (sessionId, change) =>
      postToService(
        address,
        `/terminal-sessions/${encodeURIComponent(sessionId)}/account-changed`,
        change,
        fetcher,
      ),
    loops: async (projectId) =>
      loopsResponseSchema.parse(
        await askService(address, `${ofProject(projectId)}/loops`, 'GET', fetcher),
      ),
    ledger: async (projectId, scope) =>
      loopResponseSchema.parse(
        await askService(
          address,
          `${ofProject(projectId)}/loops/${encodeURIComponent(scope)}`,
          'GET',
          fetcher,
        ),
      ).ledger,
    checkSetup: async (projectId) =>
      setupResponseSchema.parse(
        await askService(address, `${ofProject(projectId)}/setup-check`, 'POST', fetcher),
      ),
    terminalOpening: async (terminalId) =>
      openedTerminalSchema.parse(
        await askService(address, `/terminals/${encodeURIComponent(terminalId)}`, 'GET', fetcher),
      ),
    terminalClosed: (terminalId, body) =>
      postToService(address, `/terminals/${encodeURIComponent(terminalId)}/closed`, body, fetcher),
    assistantTalk: (action) => postToService(address, '/assistant/talk', { action }, fetcher),
    assistantMute: (muted) => postToService(address, '/assistant/mute', { muted }, fetcher),
    assistantStop: () => postToService(address, '/assistant/stop', {}, fetcher),
    assistantPersona: async () =>
      personaViewSchema.parse(await askService(address, '/assistant/persona', 'GET', fetcher)),
    restoreAssistantPersona: async () =>
      restoredPersonaSchema.parse(
        await askService(address, '/assistant/persona/restore', 'POST', fetcher),
      ),
    setAssistant: (patch) => postToService(address, '/settings', { assistant: patch }, fetcher),
  };
}

export function addressWhenConnected(connection: ConnectionState): ServiceAddress | null {
  return connection.kind === 'connected' ? connection.service.address : null;
}
