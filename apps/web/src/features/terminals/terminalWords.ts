import type { TerminalSession, TerminalWait } from '@crowd-control/protocol';
import { messages } from '../../messages.ts';

export function terminalPath(terminalId: string): string {
  return `/terminals/${encodeURIComponent(terminalId)}`;
}

export function terminalTitle(terminal: Pick<TerminalSession, 'title'>): string {
  return terminal.title ?? messages.terminals.untitled;
}

export function waitKind(wait: Pick<TerminalWait, 'kind'>): string {
  return messages.terminals.waitKinds[wait.kind];
}
