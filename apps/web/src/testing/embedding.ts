import { vi } from 'vitest';

export const PANEL_ORIGIN = 'vscode-webview://panel-1';

export function embedPage() {
  const postMessage = vi.fn<Window['postMessage']>();
  const embedder = { postMessage } as unknown as Window;
  vi.spyOn(window, 'parent', 'get').mockReturnValue(embedder);
  window.history.replaceState(null, '', `?embedder=${encodeURIComponent(PANEL_ORIGIN)}`);
  return { postMessage };
}
