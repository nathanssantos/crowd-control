import '@xterm/xterm/css/xterm.css';
import { FitAddon } from '@xterm/addon-fit';
import { type ITheme, Terminal as Xterm } from '@xterm/xterm';
import { useEffect, useRef, useState } from 'react';
import { cx } from '../cx.ts';

const FONT_SIZE = 13;
const LINE_HEIGHT = 1.25;
const SCROLLBACK_LINES = 2000;
const MINIMUM_CONTRAST = 4.5;
const LEAVE_KEY = 'F6';
const THEME_ATTRIBUTE = 'data-theme';

export interface TerminalSize {
  columns: number;
  rows: number;
}

export interface TerminalScreen {
  write: (data: string) => void;
}

export interface TerminalLink {
  input: (data: string) => void;
  resize: (size: TerminalSize) => void;
  close: () => void;
}

export interface TerminalProps {
  label: string;
  connect: (screen: TerminalScreen, size: TerminalSize) => TerminalLink;
  onLeave: () => void;
  className?: string;
}

function themeOf(host: HTMLElement): ITheme {
  const { backgroundColor, color } = getComputedStyle(host);
  const { color: cursor } = getComputedStyle(host.querySelector('[data-cursor]') ?? host);
  return {
    background: backgroundColor,
    foreground: color,
    cursor,
    cursorAccent: backgroundColor,
    selectionBackground: cursor,
    selectionForeground: backgroundColor,
  };
}

function isShown(host: HTMLElement): boolean {
  return host.clientWidth > 0 && host.clientHeight > 0;
}

async function fontReady(family: string): Promise<void> {
  if (!('fonts' in document)) return;
  await document.fonts.load(`${String(FONT_SIZE)}px ${family}`).catch(() => undefined);
}

export function Terminal({ label, connect, onLeave, className }: TerminalProps) {
  const host = useRef<HTMLDivElement>(null);
  const [connectOnce] = useState(() => connect);
  const leave = useRef(onLeave);

  useEffect(() => {
    leave.current = onLeave;
  }, [onLeave]);

  useEffect(() => {
    const element = host.current;
    if (!element) return undefined;
    let stop: () => void = () => undefined;
    let unmounted = false;

    const start = () => {
      if (unmounted) return;
      const terminal = new Xterm({
        fontFamily: getComputedStyle(element).fontFamily,
        fontSize: FONT_SIZE,
        lineHeight: LINE_HEIGHT,
        scrollback: SCROLLBACK_LINES,
        minimumContrastRatio: MINIMUM_CONTRAST,
        screenReaderMode: true,
        cursorBlink: false,
        theme: themeOf(element),
      });
      const fit = new FitAddon();
      terminal.loadAddon(fit);
      terminal.open(element);
      terminal.textarea?.setAttribute('aria-label', label);
      if (isShown(element)) fit.fit();
      const sizeNow = () => ({ columns: terminal.cols, rows: terminal.rows });
      const link = connectOnce(
        {
          write: (data) => {
            terminal.write(data);
          },
        },
        sizeNow(),
      );
      terminal.onData(link.input);
      terminal.onResize(() => {
        link.resize(sizeNow());
      });
      terminal.attachCustomKeyEventHandler((event) => {
        if (event.key !== LEAVE_KEY) return true;
        if (event.type === 'keydown') leave.current();
        return false;
      });
      terminal.focus();

      const sizes = new ResizeObserver(() => {
        if (isShown(element)) fit.fit();
      });
      sizes.observe(element);
      const themes = new MutationObserver(() => {
        terminal.options.theme = themeOf(element);
      });
      themes.observe(document.documentElement, { attributeFilter: [THEME_ATTRIBUTE] });
      stop = () => {
        sizes.disconnect();
        themes.disconnect();
        link.close();
        terminal.dispose();
      };
    };

    void fontReady(getComputedStyle(element).fontFamily).then(start);
    return () => {
      unmounted = true;
      stop();
    };
  }, [connectOnce, label]);

  return (
    <div
      ref={host}
      className={cx('min-h-0 min-w-0 overflow-hidden bg-canvas font-mono text-ink', className)}
    >
      <span hidden data-cursor="" className="text-accent" aria-hidden="true" />
    </div>
  );
}
