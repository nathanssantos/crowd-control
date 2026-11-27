import './fonts.css';
import './index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createHttpClient } from './api/httpClient.ts';
import { App } from './App.tsx';
import { takeEmbedToken } from './lib/embedToken.ts';
import { showThemeAskedBy } from './lib/theme.ts';
import { createPanelStore } from './store/panelStore.ts';

showThemeAskedBy(window.location.search);
const token = takeEmbedToken(window);

const root = document.getElementById('root');
if (!root) throw new Error('index.html has no #root element');

const store = createPanelStore();
const client = createHttpClient({
  token,
  onUnauthorized: () => {
    store.getState().setConnection('unauthorized');
  },
});

createRoot(root).render(
  <StrictMode>
    <App client={client} store={store} />
  </StrictMode>,
);
