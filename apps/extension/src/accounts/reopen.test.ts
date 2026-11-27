import type { AccountMove } from '@crowd-control/core';
import type { AccountChangedBody, TerminalSession } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { terminal } from '../testing/workspaces.ts';
import {
  INTERRUPT_GRACE_MS,
  REOPEN_DEADLINE_MS,
  reopenSession,
  TERMINATE_GRACE_MS,
} from './reopen.ts';

const MOVE: AccountMove = {
  fromAccountId: 'work',
  toAccountId: 'default',
  reason: 'session_near_limit',
  when: 'now',
};

function bench(options: { exitsOn?: 'SIGINT' | 'SIGTERM' | 'never'; comesBack?: boolean } = {}) {
  let time = 0;
  let alive = true;
  const signals: string[] = [];
  const typed: string[] = [];
  const reports: [string, AccountChangedBody][] = [];
  let current: TerminalSession | undefined = terminal({ pid: 900 });
  const exitsOn = options.exitsOn ?? 'SIGINT';
  return {
    signals,
    typed,
    reports,
    elapsed: () => time,
    dependencies: {
      signal: (pid: number, signal: 'SIGINT' | 'SIGTERM') => {
        signals.push(`${signal}:${String(pid)}`);
        if (signal === exitsOn) alive = false;
      },
      isAlive: () => alive,
      sleep: (delayMs: number) => {
        time += delayMs;
        return Promise.resolve();
      },
      now: () => new Date(time),
      sendText: (text: string) => {
        typed.push(text);
        if (text.includes('--resume') && options.comesBack !== false) {
          current = terminal({ pid: 901 });
        }
        if (text.includes('--resume') && options.comesBack === false) current = undefined;
      },
      sessionNow: () => current,
      report: (sessionId: string, change: AccountChangedBody) => {
        reports.push([sessionId, change]);
        return Promise.resolve();
      },
    },
  };
}

const REQUEST = {
  session: terminal({ pid: 900 }),
  move: MOVE,
  shellPid: 500,
  command: "env -u CLAUDE_CONFIG_DIR claude --resume 't1'",
  continuation: null,
};

describe('reopening a session in another account', () => {
  it('interrupts claude, waits for it to exit, resumes in the same terminal and reports it', async () => {
    const run = bench();
    expect(await reopenSession(REQUEST, run.dependencies)).toBe('reopened');
    expect(run.signals).toEqual(['SIGINT:900']);
    expect(run.typed).toEqual(["env -u CLAUDE_CONFIG_DIR claude --resume 't1'"]);
    expect(run.reports).toEqual([
      ['t1', { fromAccountId: 'work', toAccountId: 'default', reason: 'session_near_limit' }],
    ]);
  });

  it('sends the continuation once the session is back', async () => {
    const run = bench();
    await reopenSession({ ...REQUEST, continuation: 'Continue.' }, run.dependencies);
    expect(run.typed).toEqual(["env -u CLAUDE_CONFIG_DIR claude --resume 't1'", 'Continue.']);
  });

  it('terminates claude after the grace period when the interrupt is not enough', async () => {
    const run = bench({ exitsOn: 'SIGTERM' });
    expect(await reopenSession(REQUEST, run.dependencies)).toBe('reopened');
    expect(run.signals).toEqual(['SIGINT:900', 'SIGTERM:900']);
    expect(run.elapsed()).toBeGreaterThanOrEqual(INTERRUPT_GRACE_MS);
  });

  it('gives up without typing anything when claude does not exit', async () => {
    const run = bench({ exitsOn: 'never' });
    expect(await reopenSession(REQUEST, run.dependencies)).toBe('still_running');
    expect(run.typed).toEqual([]);
    expect(run.elapsed()).toBeGreaterThanOrEqual(INTERRUPT_GRACE_MS + TERMINATE_GRACE_MS);
  });

  it('does not report a session that never came back', async () => {
    const run = bench({ comesBack: false });
    expect(await reopenSession(REQUEST, run.dependencies)).toBe('not_seen_again');
    expect(run.reports).toEqual([]);
    expect(run.elapsed()).toBeGreaterThanOrEqual(REOPEN_DEADLINE_MS);
  });

  it('never signals the shell, nor a session without a process', async () => {
    const shell = bench();
    expect(
      await reopenSession({ ...REQUEST, session: terminal({ pid: 500 }) }, shell.dependencies),
    ).toBe('refused_shell');
    expect(shell.signals).toEqual([]);
    const none = bench();
    expect(await reopenSession({ ...REQUEST, session: terminal() }, none.dependencies)).toBe(
      'no_process',
    );
    expect(none.signals).toEqual([]);
  });

  it('waits until the session is seen with a new process, not the old one', async () => {
    const run = bench();
    let checks = 0;
    const dependencies = {
      ...run.dependencies,
      sessionNow: () => {
        checks += 1;
        if (checks < 3) return terminal({ pid: 900 });
        return checks < 5 ? terminal({ pid: null }) : terminal({ pid: 901 });
      },
    };
    expect(await reopenSession(REQUEST, dependencies)).toBe('reopened');
    expect(checks).toBe(5);
  });
});
