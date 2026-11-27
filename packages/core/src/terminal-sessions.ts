import type { TerminalSession } from '@crowd-control/protocol';
import type { WorkspaceState } from './workspace.ts';

export function terminalsOf(
  state: Pick<WorkspaceState, 'terminals'>,
  projectId: string,
): TerminalSession[] {
  return Object.values(state.terminals)
    .filter((terminal) => terminal.projectId === projectId)
    .sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt) || a.id.localeCompare(b.id));
}

export interface WaitingTerminal extends TerminalSession {
  waiting: NonNullable<TerminalSession['waiting']>;
}

export function waitingTerminals(state: Pick<WorkspaceState, 'terminals'>): WaitingTerminal[] {
  return Object.values(state.terminals)
    .filter((terminal): terminal is WaitingTerminal => terminal.waiting !== null)
    .sort((a, b) => a.waiting.since.localeCompare(b.waiting.since) || a.id.localeCompare(b.id));
}
