import type { CloseTerminalBody } from '@crowd-control/protocol';
import { ENV_PROGRAM, unsetInheritedSessionArguments } from '../terminals/inherited-session.ts';

const PROCESS_EXIT_REASON = 2;
export const OPENING_PROGRAM = ENV_PROGRAM;
const OPENING_SHELL = '/bin/sh';

export interface ExitStatusSeen {
  code: number | undefined;
  reason: number;
}

export function closeBodyOf(status: ExitStatusSeen | undefined): CloseTerminalBody {
  if (status?.reason !== PROCESS_EXIT_REASON) return { end: 'panel_closed' };
  return { end: 'exited', exitCode: status.code ?? null };
}

export function openingArguments(command: string): string[] {
  return [...unsetInheritedSessionArguments(), OPENING_SHELL, '-c', command];
}
