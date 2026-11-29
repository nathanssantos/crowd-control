import type { AccountMove } from '@crowd-control/core';
import type { AccountChangedBody, TerminalSession } from '@crowd-control/protocol';

export const INTERRUPT_GRACE_MS = 1000 * 3; // 3 s
export const TERMINATE_GRACE_MS = 1000 * 5; // 5 s
export const REOPEN_DEADLINE_MS = 1000 * 30; // 30 s
const POLL_MS = 100;

export interface ReopenDependencies {
  signal: (pid: number, signal: 'SIGINT' | 'SIGTERM') => void;
  isAlive: (pid: number) => boolean;
  sleep: (delayMs: number) => Promise<void>;
  now: () => Date;
  sendText: (text: string) => void;
  sessionNow: (sessionId: string) => TerminalSession | undefined;
  report: (sessionId: string, change: AccountChangedBody) => Promise<void>;
}

export interface ReopenRequest {
  session: TerminalSession;
  move: AccountMove;
  shellPid: number;
  command: string;
  continuation: string | null;
}

export type ReopenOutcome =
  'reopened' | 'no_process' | 'refused_shell' | 'still_running' | 'not_seen_again';

async function until(options: {
  condition: () => boolean;
  deadlineMs: number;
  dependencies: Pick<ReopenDependencies, 'sleep' | 'now'>;
}): Promise<boolean> {
  const { condition, deadlineMs, dependencies } = options;
  const deadline = dependencies.now().getTime() + deadlineMs;
  while (!condition()) {
    if (dependencies.now().getTime() >= deadline) return false;
    await dependencies.sleep(POLL_MS);
  }
  return true;
}

export async function reopenSession(
  request: ReopenRequest,
  dependencies: ReopenDependencies,
): Promise<ReopenOutcome> {
  const { session, move, shellPid, command, continuation } = request;
  const pid = session.pid ?? null;
  if (pid === null) return 'no_process';
  if (pid === shellPid) return 'refused_shell';
  const gone = () => !dependencies.isAlive(pid);
  dependencies.signal(pid, 'SIGINT');
  if (!(await until({ condition: gone, deadlineMs: INTERRUPT_GRACE_MS, dependencies }))) {
    dependencies.signal(pid, 'SIGTERM');
    if (!(await until({ condition: gone, deadlineMs: TERMINATE_GRACE_MS, dependencies })))
      return 'still_running';
  }
  dependencies.sendText(command);
  const seenAgain = () => {
    const now = dependencies.sessionNow(session.id);
    return now !== undefined && (now.pid ?? null) !== null && now.pid !== pid;
  };
  if (!(await until({ condition: seenAgain, deadlineMs: REOPEN_DEADLINE_MS, dependencies })))
    return 'not_seen_again';
  await dependencies.report(session.id, {
    fromAccountId: move.fromAccountId,
    toAccountId: move.toAccountId,
    reason: move.reason,
  });
  if (continuation !== null) dependencies.sendText(continuation);
  return 'reopened';
}
