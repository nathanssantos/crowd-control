import { lazyValue } from '../../lib/lazyValue.ts';

export const shellDialogs = lazyValue(() =>
  import('./renderShellDialogs.ts').then((module) => module.renderShellDialogs),
);
