import { SkeletonRows } from '@crowd-control/ui';
import { createElement, type ReactNode } from 'react';
import { messages } from '../messages.ts';
import { lazyValue } from './lazyValue.ts';

export interface LazyPage {
  load: () => Promise<void>;
  Host: () => ReactNode;
}

export function lazyPage(importer: () => Promise<() => ReactNode>): LazyPage {
  const page = lazyValue(importer);
  function Host(): ReactNode {
    const render = page.useValue();
    if (render !== null) return render();
    return createElement(
      'div',
      { className: 'flex h-full items-start justify-center p-6' },
      createElement(SkeletonRows, {
        label: messages.loading,
        rows: 5,
        className: 'w-full max-w-3xl',
      }),
    );
  }
  return { load: page.load, Host };
}
