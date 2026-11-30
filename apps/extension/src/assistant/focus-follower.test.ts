import type { TerminalSession } from '@crowd-control/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STOCK, terminal } from '../testing/workspaces.ts';
import { parentsOfTable } from '../terminals/process-chain.ts';
import { createFocusFollower, FOCUS_SETTLE_MS } from './focus-follower.ts';
import type { FocusedSession, FocusedTerminal } from './focused-session.ts';

const SHOP_SHELL = 500;
const STOCK_SHELL = 600;
const PLAIN_SHELL = 700;
const PROCESSES = parentsOfTable(['910 500', '920 600'].join('\n'));
const STOCK_FOCUS: FocusedSession = { sessionId: 'stock-session', folder: STOCK.path };

function workspaceOf(sessions: readonly TerminalSession[]) {
  return {
    terminals: Object.fromEntries(sessions.map((session) => [session.id, session])),
    projects: {},
  };
}

function bench(sessions: TerminalSession[]) {
  const shown = { terminal: null as FocusedTerminal | null };
  const moves: (FocusedSession | null)[] = [];
  const asks = { terminals: 0 };
  const follower = createFocusFollower({
    focusedTerminal: () => {
      asks.terminals += 1;
      return Promise.resolve(shown.terminal);
    },
    workspace: () => workspaceOf(sessions),
    parents: () => Promise.resolve(PROCESSES),
    focusMoved: (session) => moves.push(session),
  });
  const focus = (processId: number) => {
    shown.terminal = { processId, cwd: null };
    follower.settle();
  };
  return { follower, moves, asks, focus };
}

const SESSIONS = [
  terminal({ id: 'shop-session', pid: 910, termProgram: 'vscode' }),
  terminal({ id: 'stock-session', directory: STOCK.path, pid: 920, termProgram: 'vscode' }),
];

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the face follows the focused terminal', () => {
  it('moves once the focus settles, to the session of the terminal and back to the window', async () => {
    const { follower, moves, focus } = bench(SESSIONS);
    focus(STOCK_SHELL);
    await vi.advanceTimersByTimeAsync(FOCUS_SETTLE_MS);
    expect(follower.session()).toEqual(STOCK_FOCUS);
    focus(PLAIN_SHELL);
    await vi.advanceTimersByTimeAsync(FOCUS_SETTLE_MS);
    expect(moves).toEqual([STOCK_FOCUS, null]);
  });

  it('switching tabs quickly decides once, for the tab that stays, without flapping', async () => {
    const { moves, asks, focus } = bench(SESSIONS);
    for (const shell of [STOCK_SHELL, SHOP_SHELL, STOCK_SHELL, PLAIN_SHELL, STOCK_SHELL]) {
      focus(shell);
      await vi.advanceTimersByTimeAsync(FOCUS_SETTLE_MS / 3);
    }
    await vi.advanceTimersByTimeAsync(FOCUS_SETTLE_MS);
    expect(asks.terminals).toBe(1);
    expect(moves).toEqual([STOCK_FOCUS]);
  });

  it('coming back to the same session tells nothing again', async () => {
    const { moves, focus } = bench(SESSIONS);
    focus(STOCK_SHELL);
    await vi.advanceTimersByTimeAsync(FOCUS_SETTLE_MS);
    focus(STOCK_SHELL);
    await vi.advanceTimersByTimeAsync(FOCUS_SETTLE_MS);
    expect(moves).toEqual([STOCK_FOCUS]);
  });

  it('a decision that lands after a newer one is dropped', async () => {
    const slow: { release: () => void } = { release: () => undefined };
    const moves: (FocusedSession | null)[] = [];
    const terminals: FocusedTerminal[] = [
      { processId: STOCK_SHELL, cwd: null },
      { processId: SHOP_SHELL, cwd: null },
    ];
    let asked = 0;
    const follower = createFocusFollower({
      focusedTerminal: () => {
        const answer = terminals[asked] ?? null;
        asked += 1;
        if (asked > 1) return Promise.resolve(answer);
        return new Promise((resolve) => {
          slow.release = () => {
            resolve(answer);
          };
        });
      },
      workspace: () => workspaceOf(SESSIONS),
      parents: () => Promise.resolve(PROCESSES),
      focusMoved: (session) => moves.push(session),
    });
    follower.settle();
    await vi.advanceTimersByTimeAsync(FOCUS_SETTLE_MS);
    follower.settle();
    await vi.advanceTimersByTimeAsync(FOCUS_SETTLE_MS);
    slow.release();
    await vi.advanceTimersByTimeAsync(0);
    expect(moves.map((session) => session?.sessionId)).toEqual(['shop-session']);
    expect(follower.session()?.sessionId).toBe('shop-session');
  });

  it('a Claude session started in the focused terminal makes it the front without a new focus', async () => {
    const sessions = [SESSIONS[0] ?? terminal()];
    const { follower, moves, focus, asks } = bench(sessions);
    focus(STOCK_SHELL);
    await vi.advanceTimersByTimeAsync(FOCUS_SETTLE_MS);
    expect(moves).toEqual([]);
    follower.workspaceChanged();
    await vi.advanceTimersByTimeAsync(FOCUS_SETTLE_MS);
    expect(asks.terminals).toBe(1);
    sessions.push(SESSIONS[1] ?? terminal());
    follower.workspaceChanged();
    follower.workspaceChanged();
    await vi.advanceTimersByTimeAsync(FOCUS_SETTLE_MS);
    expect(asks.terminals).toBe(2);
    expect(moves).toEqual([STOCK_FOCUS]);
  });

  it('the service connecting after the focus lets the focused terminal be decided', async () => {
    const sessions: TerminalSession[] = [];
    const { follower, moves, focus } = bench(sessions);
    focus(STOCK_SHELL);
    await vi.advanceTimersByTimeAsync(FOCUS_SETTLE_MS);
    sessions.push(...SESSIONS);
    follower.workspaceChanged();
    await vi.advanceTimersByTimeAsync(FOCUS_SETTLE_MS);
    expect(moves).toEqual([STOCK_FOCUS]);
  });

  it('the focused session closing gives the front back to the window', async () => {
    const sessions = [...SESSIONS];
    const { follower, moves, focus, asks } = bench(sessions);
    focus(STOCK_SHELL);
    await vi.advanceTimersByTimeAsync(FOCUS_SETTLE_MS);
    sessions.shift();
    follower.workspaceChanged();
    await vi.advanceTimersByTimeAsync(FOCUS_SETTLE_MS);
    expect(asks.terminals).toBe(1);
    sessions.pop();
    follower.workspaceChanged();
    await vi.advanceTimersByTimeAsync(FOCUS_SETTLE_MS);
    expect(moves).toEqual([STOCK_FOCUS, null]);
  });

  it('once disposed, a pending focus is never decided', async () => {
    const { follower, moves, focus } = bench(SESSIONS);
    focus(STOCK_SHELL);
    follower.dispose();
    await vi.advanceTimersByTimeAsync(FOCUS_SETTLE_MS);
    expect(moves).toEqual([]);
  });
});
