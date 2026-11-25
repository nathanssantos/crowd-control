import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, type RenderResult } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { ApiClient } from '../api/client.ts';
import { PanelContext } from '../panelContext.ts';
import { createPanelStore, type PanelStore } from '../store/panelStore.ts';
import { fakeClient } from './fakeClient.ts';

export interface PanelRenderOptions {
  client?: ApiClient;
  store?: PanelStore;
  path?: string;
  routePattern?: string;
  locationState?: unknown;
}

export interface PanelRenderResult extends RenderResult {
  store: PanelStore;
}

export function renderWithPanel(
  ui: ReactNode,
  {
    client = fakeClient(),
    store = createPanelStore(),
    path = '/',
    routePattern = '*',
    locationState,
  }: PanelRenderOptions = {},
): PanelRenderResult {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const result = render(
    <QueryClientProvider client={queryClient}>
      <PanelContext value={{ client, store }}>
        <MemoryRouter initialEntries={[{ pathname: path, state: locationState }]}>
          <Routes>
            <Route path={routePattern} element={ui} />
            <Route path="/sessions/:sessionId" element={<p>session page of the test router</p>} />
          </Routes>
        </MemoryRouter>
      </PanelContext>
    </QueryClientProvider>,
  );
  return { ...result, store };
}
