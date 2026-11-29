import { describe, expect, it, vi } from 'vitest';
import {
  askToOpenTerminal,
  askToShowTerminal,
  embedderOf,
  OPEN_TERMINAL_MESSAGE_TYPE,
  openTerminalMessage,
} from './terminalMessage.ts';

const PANEL_ORIGIN = 'vscode-webview://panel-1';

function framedPage(search: string) {
  const postMessage = vi.fn();
  const parent = { postMessage } as unknown as Window;
  const page = { parent, location: { search } } as unknown as Window;
  return { page, parent, postMessage };
}

describe('message that asks the editor for a terminal', () => {
  it('carries the type and the id of the opening, and nothing else', () => {
    expect(openTerminalMessage('t-42')).toEqual({
      type: 'crowd-control:open-terminal',
      terminalId: 't-42',
    });
    expect(OPEN_TERMINAL_MESSAGE_TYPE).toBe('crowd-control:open-terminal');
  });

  it('a page opened on its own has no embedder', () => {
    expect(embedderOf(window)).toBeNull();
  });

  it('a framed page without the origin of its panel has no embedder, so it posts nowhere', () => {
    expect(embedderOf(framedPage('?theme=dark').page)).toBeNull();
    expect(embedderOf(framedPage('?embedder=').page)).toBeNull();
  });

  it('a framed page names the window around it and the origin the panel gave', () => {
    const { page, parent } = framedPage(`?theme=dark&embedder=${encodeURIComponent(PANEL_ORIGIN)}`);
    expect(embedderOf(page)).toEqual({ window: parent, origin: PANEL_ORIGIN });
  });

  it('is posted only to the origin of the panel, with the id only', () => {
    const { page, postMessage } = framedPage(`?embedder=${encodeURIComponent(PANEL_ORIGIN)}`);
    const embedder = embedderOf(page);
    if (embedder === null) throw new Error('the framed page has no embedder');
    askToOpenTerminal(embedder, 't-42');
    askToShowTerminal(embedder, 't-43');
    expect(postMessage.mock.calls).toEqual([
      [{ type: 'crowd-control:open-terminal', terminalId: 't-42' }, PANEL_ORIGIN],
      [{ type: 'crowd-control:show-terminal', terminalId: 't-43' }, PANEL_ORIGIN],
    ]);
  });
});
