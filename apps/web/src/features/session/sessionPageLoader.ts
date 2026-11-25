import { lazyValue } from '../../lib/lazyValue.ts';

export const sessionPage = lazyValue(() =>
  import('./renderSessionPage.ts').then((module) => module.renderSessionPage),
);
