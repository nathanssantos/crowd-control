import { createElement } from 'react';
import { lazyPage } from './lib/lazyPage.ts';

export const loopsPage = lazyPage(() =>
  import('./features/loops/LoopsPage.tsx').then((module) => () => createElement(module.LoopsPage)),
);

export const loopPage = lazyPage(() =>
  import('./features/loops/LoopPage.tsx').then((module) => () => createElement(module.LoopPage)),
);

export const adapterPage = lazyPage(() =>
  import('./features/adapter/AdapterPage.tsx').then(
    (module) => () => createElement(module.AdapterPage),
  ),
);

export const setupPage = lazyPage(() =>
  import('./features/setup/SetupPage.tsx').then((module) => () => createElement(module.SetupPage)),
);

export const observationPage = lazyPage(() =>
  import('./features/observation/ObservationPage.tsx').then(
    (module) => () => createElement(module.ObservationPage),
  ),
);

export const machinePage = lazyPage(() =>
  import('./features/machine/MachinePage.tsx').then(
    (module) => () => createElement(module.MachinePage),
  ),
);

export const accountsPage = lazyPage(() =>
  import('./features/accounts/AccountsPage.tsx').then(
    (module) => () => createElement(module.AccountsPage),
  ),
);

export const settingsPage = lazyPage(() =>
  import('./features/settings/SettingsPage.tsx').then(
    (module) => () => createElement(module.SettingsPage),
  ),
);

export const assistantPage = lazyPage(() =>
  import('./features/assistant/AssistantPage.tsx').then(
    (module) => () => createElement(module.AssistantPage),
  ),
);

export const signsGalleryPage =
  import.meta.env.MODE === 'proofs'
    ? lazyPage(() =>
        import('./features/assistant/SignsGalleryPage.tsx').then(
          (module) => () => createElement(module.SignsGalleryPage),
        ),
      )
    : null;
