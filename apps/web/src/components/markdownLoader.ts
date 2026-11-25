import { lazyValue } from '../lib/lazyValue.ts';

export const markdownRenderer = lazyValue(() =>
  import('./renderMarkdown.ts').then((module) => module.renderMarkdown),
);
