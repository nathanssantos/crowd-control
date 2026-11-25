import { lazyValue } from '../lib/lazyValue.ts';

export const guideLayer = lazyValue(() =>
  import('./renderGuideLayer.ts').then((module) => module.renderGuideLayer),
);
