export const OPEN_TERMINAL_MESSAGE_TYPE = 'crowd-control:open-terminal';
const SHOW_TERMINAL_MESSAGE_TYPE = 'crowd-control:show-terminal';

export interface OpenTerminalMessage {
  type: typeof OPEN_TERMINAL_MESSAGE_TYPE;
  terminalId: string;
}

export function openTerminalMessage(terminalId: string): OpenTerminalMessage {
  return { type: OPEN_TERMINAL_MESSAGE_TYPE, terminalId };
}

export function embeddingWindow(page: Window): Window | null {
  return page.parent === page ? null : page.parent;
}

export function askToOpenTerminal(embedder: Window, terminalId: string): void {
  // eslint-disable-next-line sonarjs/post-message -- the embedder is the VS Code webview, whose origin is made per panel; the extension checks the sender's origin
  embedder.postMessage(openTerminalMessage(terminalId), '*');
}

export function askToShowTerminal(embedder: Window, terminalId: string): void {
  // eslint-disable-next-line sonarjs/post-message -- the embedder is the VS Code webview, whose origin is made per panel; the extension checks the sender's origin
  embedder.postMessage({ type: SHOW_TERMINAL_MESSAGE_TYPE, terminalId }, '*');
}
