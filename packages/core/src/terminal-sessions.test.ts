import type { DomainEvent, TerminalSession } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { envelopes, FIXTURE_TIME } from './fixtures.ts';
import { terminalsOf, waitingTerminals } from './terminal-sessions.ts';
import {
  applyToWorkspace,
  emptyWorkspace,
  waitingCount,
  type WorkspaceState,
} from './workspace.ts';

function project(id: string, name: string): DomainEvent {
  return {
    type: 'project.registered',
    payload: { project: { id, name, path: `/repos/${id}`, createdAt: FIXTURE_TIME } },
  };
}

function terminal(overrides: Partial<TerminalSession> = {}): TerminalSession {
  return {
    id: 't1',
    projectId: 'p1',
    directory: '/repos/p1',
    title: 'Fix the build',
    state: 'working',
    waiting: null,
    agents: [],
    startedAt: FIXTURE_TIME,
    lastActivityAt: FIXTURE_TIME,
    ...overrides,
  };
}

function seen(overrides: Partial<TerminalSession> = {}): DomainEvent {
  return { type: 'terminal.session_seen', payload: { session: terminal(overrides) } };
}

function after(events: DomainEvent[]): WorkspaceState {
  return envelopes('workspace', events).reduce(applyToWorkspace, emptyWorkspace());
}

describe('sessions open in a terminal', () => {
  it('appear in their project, the most recent activity first', () => {
    const state = after([
      project('p1', 'Shop'),
      seen({ id: 't1', lastActivityAt: '2026-11-25T11:00:00.000Z' }),
      seen({ id: 't2', lastActivityAt: '2026-11-25T11:30:00.000Z' }),
    ]);
    expect(terminalsOf(state, 'p1').map((entry) => entry.id)).toEqual(['t2', 't1']);
    expect(terminalsOf(state, 'p2')).toEqual([]);
  });

  it('a session of any folder is shown, with no project; one that names an unknown project is not', () => {
    expect(after([seen({ projectId: null })]).terminals.t1?.projectId).toBeNull();
    expect(after([seen({ projectId: 'elsewhere' })]).terminals).toEqual({});
  });

  it('an account change the extension reported moves the session to the new account, and says why', () => {
    const state = after([
      project('p1', 'Shop'),
      seen({ accountId: 'default' }),
      {
        type: 'terminal.account_changed',
        payload: {
          terminalId: 't1',
          fromAccountId: 'default',
          toAccountId: 'personal',
          reason: 'session_near_limit',
        },
      },
      {
        type: 'terminal.account_changed',
        payload: {
          terminalId: 'gone',
          fromAccountId: 'default',
          toAccountId: 'personal',
          reason: 'limit_reached',
        },
      },
    ]);
    expect(state.terminals.t1).toMatchObject({
      accountId: 'personal',
      accountChange: {
        fromAccountId: 'default',
        toAccountId: 'personal',
        reason: 'session_near_limit',
      },
    });
    expect(Object.keys(state.terminals)).toEqual(['t1']);
  });

  it('the one that waits for an answer counts as waiting for the person', () => {
    const asking = seen({
      state: 'waiting',
      waiting: {
        kind: 'question',
        toolName: 'AskUserQuestion',
        text: 'Which base?',
        options: ['main'],
        since: FIXTURE_TIME,
      },
    });
    const state = after([project('p1', 'Shop'), seen({ id: 't0' }), asking]);
    expect(waitingTerminals(state).map((entry) => entry.waiting.text)).toEqual(['Which base?']);
    expect(waitingCount(state)).toBe(1);
  });

  it('leaves the tree when it closes, and stays without a project when its project leaves', () => {
    const closed = after([
      project('p1', 'Shop'),
      seen(),
      { type: 'terminal.session_closed', payload: { terminalId: 't1' } },
    ]);
    expect(closed.terminals).toEqual({});
    const removed = after([
      project('p1', 'Shop'),
      seen(),
      { type: 'project.removed', payload: { projectId: 'p1' } },
    ]);
    expect(removed.terminals.t1?.projectId).toBeNull();
  });
});
