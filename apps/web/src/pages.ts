import { createElement } from 'react';
import { lazyPage } from './lib/lazyPage.ts';

export const loopsPage = lazyPage(() =>
  import('./features/loops/LoopsPage.tsx').then((module) => () => createElement(module.LoopsPage)),
);

export const loopPage = lazyPage(() =>
  import('./features/loops/LoopPage.tsx').then((module) => () => createElement(module.LoopPage)),
);

export const workPage = lazyPage(() =>
  import('./features/work/WorkPage.tsx').then((module) => () => createElement(module.WorkPage)),
);

export const workItemPage = lazyPage(() =>
  import('./features/work/WorkItemPage.tsx').then(
    (module) => () => createElement(module.WorkItemPage),
  ),
);

export const adapterPage = lazyPage(() =>
  import('./features/adapter/AdapterPage.tsx').then(
    (module) => () => createElement(module.AdapterPage),
  ),
);

export const setupPage = lazyPage(() =>
  import('./features/setup/SetupPage.tsx').then((module) => () => createElement(module.SetupPage)),
);

export const terminalPage = lazyPage(() =>
  import('./features/terminals/TerminalPage.tsx').then(
    (module) => () => createElement(module.TerminalPage),
  ),
);

export const observationPage = lazyPage(() =>
  import('./features/observation/ObservationPage.tsx').then(
    (module) => () => createElement(module.ObservationPage),
  ),
);

export const worktreesPage = lazyPage(() =>
  import('./features/worktrees/WorktreesPage.tsx').then(
    (module) => () => createElement(module.WorktreesPage),
  ),
);

export const machinePage = lazyPage(() =>
  import('./features/machine/MachinePage.tsx').then(
    (module) => () => createElement(module.MachinePage),
  ),
);

export const planningPage = lazyPage(() =>
  import('./features/planning/PlanningPage.tsx').then(
    (module) => () => createElement(module.PlanningPage),
  ),
);
