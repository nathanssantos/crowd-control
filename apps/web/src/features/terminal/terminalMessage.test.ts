import { describe, expect, it, vi } from 'vitest';
import {
  askToOpenTerminal,
  embeddingWindow,
  OPEN_TERMINAL_MESSAGE_TYPE,
  openTerminalMessage,
} from './terminalMessage.ts';

function embeddedPage(): { page: Window; postMessage: ReturnType<typeof vi.fn> } {
  const postMessage = vi.fn();
  const embedder = { postMessage } as unknown as Window;
  return { page: { parent: embedder } as unknown as Window, postMessage };
}

describe('message that asks the editor for a terminal', () => {
  it('carries the type and the id of the opening, and nothing else', () => {
    expect(openTerminalMessage('t-42')).toEqual({
      type: 'crowd-control:open-terminal',
      terminalId: 't-42',
    });
    expect(OPEN_TERMINAL_MESSAGE_TYPE).toBe('crowd-control:open-terminal');
  });

  it('a page opened on its own has no window that embeds it', () => {
    expect(embeddingWindow(window)).toBeNull();
  });

  it('a page inside a frame names the window around it', () => {
    const { page } = embeddedPage();
    expect(embeddingWindow(page)).toBe(page.parent);
  });

  it('is posted to the window around the page, with the id only', () => {
    const { page, postMessage } = embeddedPage();
    askToOpenTerminal(page.parent, 't-42');
    expect(postMessage).toHaveBeenCalledExactlyOnceWith(
      { type: 'crowd-control:open-terminal', terminalId: 't-42' },
      '*',
    );
  });
});
