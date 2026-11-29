export const OPEN_TERMINAL_MESSAGE_TYPE = 'crowd-control:open-terminal';
const SHOW_TERMINAL_MESSAGE_TYPE = 'crowd-control:show-terminal';

export interface OpenTerminalMessage {
  type: typeof OPEN_TERMINAL_MESSAGE_TYPE;
  terminalId: string;
}

export function openTerminalMessage(terminalId: string): OpenTerminalMessage {
  return { type: OPEN_TERMINAL_MESSAGE_TYPE, terminalId };
}

export const EMBEDDER_PARAMETER = 'embedder';

export interface Embedder {
  window: Window;
  origin: string;
}

export function embedderOf(page: Pick<Window, 'parent' | 'location'>): Embedder | null {
  if (page.parent === page) return null;
  const origin = new URLSearchParams(page.location.search).get(EMBEDDER_PARAMETER);
  return origin === null || origin === '' ? null : { window: page.parent, origin };
}

export function askToOpenTerminal(embedder: Embedder, terminalId: string): void {
  embedder.window.postMessage(openTerminalMessage(terminalId), embedder.origin);
}

export function askToShowTerminal(embedder: Embedder, terminalId: string): void {
  embedder.window.postMessage({ type: SHOW_TERMINAL_MESSAGE_TYPE, terminalId }, embedder.origin);
}
