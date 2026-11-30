import { accountMoveFor, everyAccountAtLimit } from '@crowd-control/core';
import { describe, expect, it } from 'vitest';
import type { WindowRecord } from '../alerts/election.ts';
import { ownerOfProcesses } from '../alerts/election.ts';
import { limit, withAccounts } from '../testing/accounts.ts';
import { terminal } from '../testing/workspaces.ts';
import {
  accountActions,
  foldersToRegister,
  orderWithFirst,
  switchingSentence,
  switchingToggled,
} from './account-actions.ts';
import {
  CONTINUE_AFTER_THE_LIMIT,
  continuationOf,
  editorReopenCommand,
  limitKey,
  limitNotice,
  limitStarted,
  moveAction,
  moveKey,
  outsideNotice,
  reopenCommand,
} from './moves.ts';
import { INHERITED_SESSION_VARIABLES } from '../terminals/inherited-session.ts';
import { quotedForShell } from './shell.ts';
import { environmentDescription, terminalEnvironmentFor } from './terminal-account.ts';

const NOW = new Date('2026-11-27T15:00:00.000Z');
const CLOCK = { now: NOW, timeZone: 'UTC' };

describe('the account of new terminals', () => {
  it('sets the folder of the account in use for the project of the window', () => {
    expect(
      terminalEnvironmentFor({ workspace: withAccounts(), projectId: 'p-stock', now: NOW }),
    ).toEqual({
      kind: 'set',
      folder: '/accounts/work',
      accountName: 'Trabalho',
    });
  });

  it('removes the variable for the machine account', () => {
    expect(
      terminalEnvironmentFor({ workspace: withAccounts(), projectId: 'p-shop', now: NOW }),
    ).toEqual({
      kind: 'remove',
      accountName: 'Conta desta máquina',
    });
  });

  it('keeps what terminals have when no account has room', () => {
    const workspace = withAccounts();
    workspace.limits = { default: { five_hour: limit('five_hour', 1, { status: 'rejected' }) } };
    expect(terminalEnvironmentFor({ workspace, projectId: 'p-shop', now: NOW })).toEqual({
      kind: 'keep',
    });
  });

  it('says which account the variable stands for', () => {
    expect(environmentDescription({ kind: 'keep' })).toBeNull();
    expect(environmentDescription({ kind: 'remove', accountName: 'Conta desta máquina' })).toBe(
      'Terminais novos entram na conta do Claude: Conta desta máquina.',
    );
  });
});

function record(windowId: string, overrides: Partial<WindowRecord> = {}): WindowRecord {
  return {
    windowId,
    pid: 100,
    folders: [],
    focused: false,
    focusedAt: null,
    seenAt: NOW.toISOString(),
    terminalPids: [],
    ...overrides,
  };
}

describe('who acts on a move', () => {
  const session = terminal({ termProgram: 'vscode' });
  const records = [
    record('mine', { folders: ['/work/loja'], terminalPids: [500] }),
    record('other', { terminalPids: [600], focused: true }),
  ];

  it('the window whose terminal runs the session reopens it at once, or waits for the turn', () => {
    const decide = (when: 'now' | 'turn_end', windowId: string) =>
      moveAction({ session, move: { when }, records, windowId, processChain: [900, 500] });
    expect(decide('now', 'mine')).toBe('reopen');
    expect(decide('turn_end', 'mine')).toBe('wait');
    expect(decide('now', 'other')).toBe('another_window');
    expect(
      moveAction({
        session: terminal(),
        move: { when: 'now' },
        records,
        windowId: 'mine',
        processChain: [900, 500],
      }),
    ).toBe('reopen');
  });

  it('nobody reopens a session no terminal owns: the chosen window only shows the command', () => {
    const decide = (windowId: string) =>
      moveAction({ session, move: { when: 'now' }, records, windowId, processChain: [901, 77] });
    expect(decide('mine')).toBe('notify_outside');
    expect(decide('other')).toBe('another_window');
  });

  it('a session of another terminal program is never reopened, even with a matching shell', () => {
    const outside = terminal({ termProgram: 'iTerm.app' });
    const decide = (windowId: string) =>
      moveAction({
        session: outside,
        move: { when: 'now' },
        records,
        windowId,
        processChain: [900, 500],
      });
    expect(decide('mine')).toBe('notify_outside');
    expect(decide('other')).toBe('another_window');
  });

  it('finds the window that owns a process chain, nearest process first', () => {
    expect(ownerOfProcesses(records, [600, 500])).toBe('other');
    expect(ownerOfProcesses(records, [1, 2])).toBeNull();
  });
});

describe('the move of a session, as the core decides it', () => {
  it('has one key per session, accounts and the last change', () => {
    const session = terminal({ id: 't9', startedAt: '2026-11-27T12:00:00.000Z' });
    const move = { fromAccountId: 'work', toAccountId: 'default' };
    expect(moveKey(session, move)).toBe('move|t9|work>default|2026-11-27T12:00:00.000Z');
    const changed = terminal({
      id: 't9',
      accountChange: {
        fromAccountId: 'default',
        toAccountId: 'work',
        reason: 'session_near_limit',
        at: '2026-11-27T13:00:00.000Z',
      },
    });
    expect(moveKey(changed, move)).toBe('move|t9|work>default|2026-11-27T13:00:00.000Z');
  });

  it('reopens with the folder of the account, or without the variable for the machine', () => {
    expect(reopenCommand('abc-1', { configDirectory: "/accounts/the team's" })).toBe(
      `CLAUDE_CONFIG_DIR='/accounts/the team'\\''s' claude --resume 'abc-1'`,
    );
    expect(reopenCommand('abc-1', { configDirectory: null })).toBe(
      "env -u CLAUDE_CONFIG_DIR claude --resume 'abc-1'",
    );
    expect(quotedForShell('plain')).toBe("'plain'");
  });

  it('reopens in the editor as a session of its own, the copied command outside it stays short', () => {
    const reopened = editorReopenCommand('abc-1', { configDirectory: '/accounts/work' });
    expect(reopened.endsWith(`CLAUDE_CONFIG_DIR='/accounts/work' claude --resume 'abc-1'`)).toBe(
      true,
    );
    for (const variable of INHERITED_SESSION_VARIABLES) {
      expect(reopened).toContain(`-u ${variable} `);
    }
    expect(reopenCommand('abc-1', { configDirectory: '/accounts/work' })).not.toContain(
      'CLAUDECODE',
    );
  });

  it('asks to continue only after a turn that stopped at the limit, and says what stopped', () => {
    expect(continuationOf({ state: 'failed', agents: [] }, { reason: 'limit_reached' })).toBe(
      CONTINUE_AFTER_THE_LIMIT,
    );
    expect(
      continuationOf(
        { state: 'failed', agents: [{ id: 'a1', agentType: null }] },
        { reason: 'weekly_limit' },
      ),
    ).toBe(
      `${CONTINUE_AFTER_THE_LIMIT} O que rodava em segundo plano parou junto com o processo: religue o que ainda faz falta.`,
    );
    expect(continuationOf({ state: 'idle', agents: [] }, { reason: 'limit_reached' })).toBeNull();
    expect(
      continuationOf({ state: 'failed', agents: [] }, { reason: 'session_near_limit' }),
    ).toBeNull();
  });

  it('tells about a session outside VS Code, with the command to reopen it', () => {
    const workspace = withAccounts();
    const session = terminal({ id: 'far', title: null, termProgram: 'iTerm.app' });
    expect(outsideNotice({ session, target: workspace.accounts.work!, workspace })).toEqual({
      text: 'Loja: Sessão sem título precisa passar para a conta Trabalho. Ela roda fora do VS Code: reabra com o comando.',
      command: "CLAUDE_CONFIG_DIR='/accounts/work' claude --resume 'far'",
    });
  });

  it('is what accountMoveFor gives for a session of an account near its limit', () => {
    const workspace = withAccounts();
    workspace.limits.work = { five_hour: limit('five_hour', 0.95) };
    workspace.accounts.work = { ...workspace.accounts.work!, allowedProjectIds: null };
    const working = terminal({ accountId: 'work', state: 'working' });
    expect(accountMoveFor(workspace, { session: working, now: NOW })).toEqual({
      fromAccountId: 'work',
      toAccountId: 'default',
      reason: 'session_near_limit',
      when: 'turn_end',
    });
  });
});

describe('every account at its limit', () => {
  function atTheLimit() {
    const workspace = withAccounts();
    workspace.terminals = { t1: terminal() };
    workspace.limits = {
      default: { five_hour: limit('five_hour', 1, { status: 'rejected' }) },
      work: { five_hour: limit('five_hour', 1, { status: 'rejected' }) },
    };
    return workspace;
  }

  it('is told when it starts, not while it lasts, and not before the first state', () => {
    const fine = { ...withAccounts(), terminals: { t1: terminal() } };
    const blocked = atTheLimit();
    expect(limitStarted({ before: fine, after: blocked, now: NOW })).toEqual(
      everyAccountAtLimit(blocked, NOW),
    );
    expect(limitStarted({ before: blocked, after: blocked, now: NOW })).toBeNull();
    expect(limitStarted({ before: null, after: blocked, now: NOW })).toBeNull();
    expect(limitStarted({ before: fine, after: null, now: NOW })).toBeNull();
  });

  it('says when the first account comes back, when it is known', () => {
    expect(
      limitNotice({ projectIds: ['p-shop'], firstBackAt: '2026-11-27T16:00:00.000Z' }, CLOCK),
    ).toBe('Todas as contas estão no limite. A primeira volta às 16:00.');
    expect(limitNotice({ projectIds: ['p-shop'], firstBackAt: null }, CLOCK)).toBe(
      'Todas as contas estão no limite.',
    );
    expect(limitKey({ projectIds: [], firstBackAt: null })).toBe('limit|unknown');
    expect(limitKey({ projectIds: [], firstBackAt: '2026-11-27T16:00:00.000Z' })).toBe(
      'limit|2026-11-27T16:00:00.000Z',
    );
  });
});

describe('what the list of accounts offers', () => {
  it('offers to use an account first, to turn it on or off, and the screen', () => {
    const workspace = withAccounts();
    expect(accountActions(workspace.accounts.default!, workspace)).toEqual([
      { action: 'use_first', label: 'Usar primeiro' },
      { action: 'disable', label: 'Desligar' },
      { action: 'open_screen', label: 'Abrir a tela de contas' },
    ]);
    expect(accountActions(workspace.accounts.work!, workspace).map((item) => item.action)).toEqual([
      'disable',
      'open_screen',
    ]);
    expect(accountActions(workspace.accounts.off!, workspace)[1]).toEqual({
      action: 'enable',
      label: 'Ligar',
    });
  });

  it('puts an account first and keeps the rest in order', () => {
    expect(orderWithFirst(['work', 'default', 'off'], 'off')).toEqual(['off', 'work', 'default']);
  });

  it('turns the automatic switch on and off, keeping the threshold', () => {
    const settings = withAccounts().settings;
    expect(switchingToggled(settings)).toEqual({ automatic: false, sessionThreshold: 0.9 });
    expect(
      switchingToggled({
        ...settings,
        accountSwitching: { automatic: false, sessionThreshold: 0.8 },
      }),
    ).toEqual({
      automatic: true,
      sessionThreshold: 0.8,
    });
    expect(switchingSentence(settings)).toBe('Troca de conta automática ligada.');
    expect(
      switchingSentence({
        ...settings,
        accountSwitching: { automatic: false, sessionThreshold: 0.9 },
      }),
    ).toBe('Troca de conta automática desligada.');
  });
});

describe('the folders of the window as projects', () => {
  it('registers only the folders that are not projects yet, named after the folder', () => {
    const { projects } = withAccounts();
    expect(foldersToRegister(['/work/loja', '/work/caixa', '/'], projects)).toEqual([
      { path: '/work/caixa', name: 'caixa' },
      { path: '/', name: '/' },
    ]);
  });
});
