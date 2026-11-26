import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { HomePage } from './features/home/HomePage.tsx';
import { SessionPageHost } from './features/session/SessionPageHost.tsx';
import { AppShell } from './features/shell/AppShell.tsx';
import { ConnectionGate } from './features/shell/ConnectionGate.tsx';
import {
  adapterPage,
  loopPage,
  loopsPage,
  machinePage,
  observationPage,
  planningPage,
  setupPage,
  terminalPage,
  workItemPage,
  workPage,
  worktreesPage,
} from './pages.ts';
import { PanelContext, type PanelServices } from './panelContext.ts';
import { startEventFeed } from './store/eventFeed.ts';

export function App({ client, store }: PanelServices) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
      }),
  );
  const services = useMemo(() => ({ client, store }), [client, store]);

  useEffect(() => startEventFeed({ client, store }), [client, store]);

  return (
    <QueryClientProvider client={queryClient}>
      <PanelContext value={services}>
        <ConnectionGate>
          <BrowserRouter>
            <Routes>
              <Route element={<AppShell />}>
                <Route index element={<HomePage />} />
                <Route path="sessions/:sessionId" element={<SessionPageHost />} />
                <Route path="projects/:projectId/loops" element={<loopsPage.Host />} />
                <Route path="projects/:projectId/loops/:scope" element={<loopPage.Host />} />
                <Route path="projects/:projectId/setup" element={<setupPage.Host />} />
                <Route path="projects/:projectId/adapter" element={<adapterPage.Host />} />
                <Route path="projects/:projectId/worktrees" element={<worktreesPage.Host />} />
                <Route path="terminals/:terminalId" element={<terminalPage.Host />} />
                <Route path="observation" element={<observationPage.Host />} />
                <Route path="setup" element={<machinePage.Host />} />
                <Route path="work" element={<workPage.Host />} />
                <Route path="plan" element={<planningPage.Host />} />
                <Route path="projects/:projectId/work/:key" element={<workItemPage.Host />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </ConnectionGate>
      </PanelContext>
    </QueryClientProvider>
  );
}
