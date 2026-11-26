import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Terminal, type TerminalLink, type TerminalProps } from './Terminal.tsx';

interface FakeXterm {
  options: Record<string, unknown>;
  textarea: HTMLTextAreaElement | undefined;
  written: string[];
  focused: number;
  disposed: boolean;
  type: (data: string) => void;
  grow: (columns: number, rows: number) => void;
  press: (event: KeyboardEvent) => boolean;
}

const xterms: FakeXterm[] = vi.hoisted(() => []);

vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    fit() {
      return undefined;
    }
  },
}));

vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    cols = 80;
    rows = 24;
    textarea: HTMLTextAreaElement | undefined;
    written: string[] = [];
    focused = 0;
    disposed = false;
    options: Record<string, unknown>;
    private onDataListener: (data: string) => void = () => undefined;
    private onResizeListener: () => void = () => undefined;
    private keyHandler: (event: KeyboardEvent) => boolean = () => true;

    constructor(options: Record<string, unknown>) {
      this.options = options;
      xterms.push(this);
    }
    loadAddon() {
      return undefined;
    }
    open(host: HTMLElement) {
      this.textarea = document.createElement('textarea');
      host.append(this.textarea);
    }
    write(data: string) {
      this.written.push(data);
    }
    focus() {
      this.focused += 1;
    }
    onData(listener: (data: string) => void) {
      this.onDataListener = listener;
    }
    onResize(listener: () => void) {
      this.onResizeListener = listener;
    }
    attachCustomKeyEventHandler(handler: (event: KeyboardEvent) => boolean) {
      this.keyHandler = handler;
    }
    dispose() {
      this.disposed = true;
    }
    type(data: string) {
      this.onDataListener(data);
    }
    grow(columns: number, rows: number) {
      this.cols = columns;
      this.rows = rows;
      this.onResizeListener();
    }
    press(event: KeyboardEvent) {
      return this.keyHandler(event);
    }
  },
}));

async function renderTerminal(overrides: Partial<TerminalProps> = {}) {
  xterms.length = 0;
  const link: TerminalLink = {
    input: vi.fn<TerminalLink['input']>(),
    resize: vi.fn<TerminalLink['resize']>(),
    close: vi.fn<() => void>(),
  };
  const connect = vi.fn<TerminalProps['connect']>(() => link);
  const onLeave = vi.fn<() => void>();
  const result = render(
    <Terminal label="Terminal of the test" connect={connect} onLeave={onLeave} {...overrides} />,
  );
  await waitFor(() => {
    expect(xterms).toHaveLength(1);
  });
  const [xterm] = xterms;
  if (!xterm) throw new Error('no terminal was drawn');
  return { ...result, xterm, link, connect, onLeave };
}

describe('the terminal', () => {
  it('connects once, at the size it was drawn, and takes the focus', async () => {
    const { connect, xterm } = await renderTerminal();
    expect(connect).toHaveBeenCalledTimes(1);
    expect(connect.mock.calls[0]?.[1]).toEqual({ columns: 80, rows: 24 });
    expect(xterm.focused).toBe(1);
  });

  it('has a name for who does not see it, and follows the screen reader', async () => {
    const { xterm } = await renderTerminal();
    expect(screen.getByLabelText('Terminal of the test')).toBe(xterm.textarea);
    expect(xterm.options.screenReaderMode).toBe(true);
  });

  it('keeps every colour the command chose readable on both themes', async () => {
    const { xterm } = await renderTerminal();
    expect(xterm.options.minimumContrastRatio).toBe(4.5);
  });

  it('what arrives is written, what is typed is sent', async () => {
    const { xterm, connect, link } = await renderTerminal();
    connect.mock.calls[0]?.[0].write('hello');
    xterm.type('abc');
    xterm.grow(100, 30);
    expect(xterm.written).toEqual(['hello']);
    expect(link.input).toHaveBeenCalledWith('abc');
    expect(link.resize).toHaveBeenCalledWith({ columns: 100, rows: 30 });
  });

  it('the keyboard has a way out', async () => {
    const { xterm, onLeave } = await renderTerminal();
    expect(xterm.press(new KeyboardEvent('keydown', { key: 'F6' }))).toBe(false);
    expect(onLeave).toHaveBeenCalledTimes(1);
    expect(xterm.press(new KeyboardEvent('keydown', { key: 'Tab' }))).toBe(true);
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it('follows the theme of the panel', async () => {
    const { xterm } = await renderTerminal();
    const before = xterm.options.theme;
    act(() => {
      document.documentElement.setAttribute('data-theme', 'light');
    });
    await waitFor(() => {
      expect(xterm.options.theme).not.toBe(before);
    });
  });

  it('leaving the screen closes the connection', async () => {
    const { unmount, link, xterm } = await renderTerminal();
    unmount();
    expect(link.close).toHaveBeenCalledTimes(1);
    expect(xterm.disposed).toBe(true);
  });

  it('a screen that left before the font was ready opens nothing', async () => {
    xterms.length = 0;
    const connect = vi.fn<TerminalProps['connect']>();
    const { unmount } = render(
      <Terminal label="gone" connect={connect} onLeave={vi.fn<() => void>()} />,
    );
    unmount();
    fireEvent(window, new Event('focus'));
    await Promise.resolve();
    expect(connect).not.toHaveBeenCalled();
  });
});
