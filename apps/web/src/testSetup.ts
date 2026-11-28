import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { flowGraph } from './features/flow/flowGraphLoader.ts';
import {
  accountsPage,
  adapterPage,
  assistantPage,
  loopPage,
  loopsPage,
  machinePage,
  observationPage,
  settingsPage,
  setupPage,
} from './pages.ts';

class InertResizeObserver {
  observe() {
    return undefined;
  }
  unobserve() {
    return undefined;
  }
  disconnect() {
    return undefined;
  }
}

globalThis.ResizeObserver = InertResizeObserver;
Element.prototype.hasPointerCapture = () => false;
Element.prototype.setPointerCapture = () => undefined;
Element.prototype.releasePointerCapture = () => undefined;
Element.prototype.scrollIntoView = () => undefined;

await Promise.all([
  flowGraph.load(),
  loopsPage.load(),
  loopPage.load(),
  adapterPage.load(),
  setupPage.load(),
  observationPage.load(),
  machinePage.load(),
  accountsPage.load(),
  settingsPage.load(),
  assistantPage.load(),
]);

afterEach(() => {
  cleanup();
});
