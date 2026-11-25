import { createContext, useContext } from 'react';
import { useStore } from 'zustand';
import type { ApiClient } from './api/client.ts';
import type { PanelState, PanelStore } from './store/panelStore.ts';

export interface PanelServices {
  client: ApiClient;
  store: PanelStore;
}

export const PanelContext = createContext<PanelServices | null>(null);

function usePanelServices(): PanelServices {
  const services = useContext(PanelContext);
  if (!services) throw new Error('PanelProvider is missing above this component');
  return services;
}

export function useApiClient(): ApiClient {
  return usePanelServices().client;
}

export function usePanelStoreApi(): PanelStore {
  return usePanelServices().store;
}

export function usePanelStore<T>(selector: (state: PanelState) => T): T {
  return useStore(usePanelServices().store, selector);
}
