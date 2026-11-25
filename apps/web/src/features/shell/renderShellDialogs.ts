import { createElement, type ReactNode } from 'react';
import type { ShellDialogsProps } from './shellDialog.ts';
import { ShellDialogs } from './ShellDialogs.tsx';

export function renderShellDialogs(props: ShellDialogsProps): ReactNode {
  return createElement(ShellDialogs, props);
}
