import { createElement, type ReactNode } from 'react';
import { SessionPage } from './SessionPage.tsx';

export function renderSessionPage(): ReactNode {
  return createElement(SessionPage);
}
