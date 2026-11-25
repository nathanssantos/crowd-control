import { createElement, type ReactNode } from 'react';
import { GuideLayer } from './GuideLayer.tsx';
import type { GuideRunner } from './useGuideRunner.ts';

export function renderGuideLayer(runner: GuideRunner): ReactNode {
  return createElement(GuideLayer, { runner });
}
