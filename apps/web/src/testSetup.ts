import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { markdownRenderer } from './components/markdownLoader.ts';
import { sessionPage } from './features/session/sessionPageLoader.ts';
import { settingsForm } from './features/settings/settingsFormLoader.ts';
import { shellDialogs } from './features/shell/shellDialogsLoader.ts';
import { flowGraph } from './features/flow/flowGraphLoader.ts';
import { guideLayer } from './guides/guideLayerLoader.ts';
import { loopPage, loopsPage, machinePage, setupPage, workPage } from './pages.ts';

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
  markdownRenderer.load(),
  guideLayer.load(),
  shellDialogs.load(),
  settingsForm.load(),
  sessionPage.load(),
  flowGraph.load(),
  loopsPage.load(),
  loopPage.load(),
  workPage.load(),
  setupPage.load(),
  machinePage.load(),
]);

afterEach(() => {
  cleanup();
});
