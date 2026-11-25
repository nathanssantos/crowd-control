import { Terminal, type TerminalProps } from '@crowd-control/ui';
import { createElement, type ReactNode } from 'react';

export function renderTerminal(props: TerminalProps & { key: string }): ReactNode {
  const { key, ...rest } = props;
  return createElement(Terminal, { key, ...rest });
}
