import { TextScaleScope } from '@crowd-control/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { ConnectionGate } from './features/frame/ConnectionGate.tsx';
import { ScreenFrame } from './features/frame/ScreenFrame.tsx';
import { ScreenList } from './features/screens/ScreenList.tsx';
import {
  accountsPage,
  adapterPage,
  assistantPage,
  loopPage,
  loopsPage,
  machinePage,
  observationPage,
  settingsPage,
  setupPage,
  signsGalleryPage,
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
        <TextScaleScope scale="dense">
          <ConnectionGate>
            <BrowserRouter>
              <Routes>
                <Route element={<ScreenFrame />}>
                  <Route index element={<ScreenList />} />
                  <Route path="setup" element={<machinePage.Host />} />
                  <Route path="accounts" element={<accountsPage.Host />} />
                  <Route path="settings" element={<settingsPage.Host />} />
                  <Route path="observation" element={<observationPage.Host />} />
                  <Route path="assistant" element={<assistantPage.Host />} />
                  {signsGalleryPage === null ? null : (
                    <Route path="assistant/signs" element={<signsGalleryPage.Host />} />
                  )}
                  <Route path="projects/:projectId/loops" element={<loopsPage.Host />} />
                  <Route path="projects/:projectId/loops/:scope" element={<loopPage.Host />} />
                  <Route path="projects/:projectId/setup" element={<setupPage.Host />} />
                  <Route path="projects/:projectId/adapter" element={<adapterPage.Host />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Route>
              </Routes>
            </BrowserRouter>
          </ConnectionGate>
        </TextScaleScope>
      </PanelContext>
    </QueryClientProvider>
  );
}
