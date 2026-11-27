import type { AccountChangedBody, AccountSwitching } from '@crowd-control/protocol';
import type { ConnectionState } from './supervisor.ts';
import { type Fetcher, postToService, type ServiceAddress } from './service-client.ts';

export interface ServiceActions {
  dismiss: (key: string) => Promise<void>;
  restore: (key: string) => Promise<void>;
  setAlerts: (enabled: boolean) => Promise<void>;
  setSwitching: (switching: AccountSwitching) => Promise<void>;
  registerProject: (path: string, name: string) => Promise<void>;
  orderAccounts: (accountIds: string[]) => Promise<void>;
  setAccountEnabled: (accountId: string, enabled: boolean) => Promise<void>;
  reportAccountChange: (sessionId: string, change: AccountChangedBody) => Promise<void>;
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
  };
}

export function addressWhenConnected(connection: ConnectionState): ServiceAddress | null {
  return connection.kind === 'connected' ? connection.service.address : null;
}
