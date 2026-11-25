import './fonts.css';
import './index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { ApiClient } from './api/client.ts';
import { createHttpClient } from './api/httpClient.ts';
import { App } from './App.tsx';
import { createPanelStore, type PanelStore } from './store/panelStore.ts';

async function clientFor(store: PanelStore): Promise<ApiClient> {
  if (import.meta.env.DEV) {
    const { demoPaceMs, demoRequested } = await import('./demo/demoFlag.ts');
    if (demoRequested(window.location.search)) {
      const { createDemoClient } = await import('./demo/demoClient.ts');
      const paceMs = demoPaceMs(window.location.search);
      return createDemoClient(paceMs === null ? {} : { paceMs });
    }
  }
  return createHttpClient({
    onUnauthorized: () => {
      store.getState().setConnection('unauthorized');
    },
  });
}

const root = document.getElementById('root');
if (!root) throw new Error('index.html has no #root element');

const store = createPanelStore();
const client = await clientFor(store);

createRoot(root).render(
  <StrictMode>
    <App client={client} store={store} />
  </StrictMode>,
);
