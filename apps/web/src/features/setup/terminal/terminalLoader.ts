import { lazyValue } from '../../../lib/lazyValue.ts';

export const terminalScreen = lazyValue(() =>
  import('./renderTerminal.ts').then((module) => module.renderTerminal),
);
