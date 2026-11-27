import type { ConnectionState } from './supervisor.ts';
import { type Fetcher, postToService, type ServiceAddress } from './service-client.ts';

export interface ServiceActions {
  dismiss: (key: string) => Promise<void>;
  restore: (key: string) => Promise<void>;
  setAlerts: (enabled: boolean) => Promise<void>;
}

export function serviceActions(address: ServiceAddress, fetcher: Fetcher): ServiceActions {
  return {
    dismiss: (key) => postToService(address, '/waiting/dismiss', { key }, fetcher),
    restore: (key) => postToService(address, '/waiting/restore', { key }, fetcher),
    setAlerts: (enabled) =>
      postToService(address, '/settings', { alertsEnabled: enabled }, fetcher),
  };
}

export function addressWhenConnected(connection: ConnectionState): ServiceAddress | null {
  return connection.kind === 'connected' ? connection.service.address : null;
}
