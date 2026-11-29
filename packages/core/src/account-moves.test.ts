import { type Account, DEFAULT_ACCOUNT, type TerminalSession } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import {
  accountForProject,
  accountMoveFor,
  everyAccountAtLimit,
  leaveReasonOf,
} from './accounts.ts';
import { emptyWorkspace, type UsageLimit, type WorkspaceState } from './workspace.ts';

const NOW = new Date('2026-11-25T15:00:00.000Z');
const IN_ONE_HOUR = '2026-11-25T16:00:00.000Z';
const IN_TWO_HOURS = '2026-11-25T17:00:00.000Z';
const IN_THREE_DAYS = '2026-11-28T16:00:00.000Z';
const TEN_MINUTES_AGO = '2026-11-25T14:50:00.000Z';
const POLICY = { sessionThreshold: 0.9 };

function limit(limitType: string, extra: Partial<UsageLimit> = {}): UsageLimit {
  return {
    limitType,
    status: 'allowed',
    utilization: 0.2,
    resetsAt: IN_ONE_HOUR,
    usingOverage: false,
    observedAt: TEN_MINUTES_AGO,
    ...extra,
  };
}

const NEAR = limit('five_hour', { utilization: 0.92 });
const SESSION_REACHED = limit('five_hour', { utilization: 1, status: 'rejected' });
const WEEK_REACHED = limit('seven_day', {
  utilization: 1,
  status: 'rejected',
  resetsAt: IN_THREE_DAYS,
});

const SIGNED_IN = {
  organization: null,
  plan: 'max',
  email: 'person@home.test',
  authentication: null,
  checkedAt: TEN_MINUTES_AGO,
};

const machine: Account = { ...DEFAULT_ACCOUNT, identity: SIGNED_IN };
const personal: Account = {
  ...DEFAULT_ACCOUNT,
  identity: SIGNED_IN,
  id: 'personal',
  label: 'Personal',
  configDirectory: '/accounts/personal',
};
const spare: Account = { ...personal, id: 'spare', label: 'Spare', configDirectory: '/accounts/s' };

function workspace(
  limits: Record<string, UsageLimit[]> = {},
  accounts: Account[] = [personal],
): WorkspaceState {
  const base = emptyWorkspace();
  return {
    ...base,
    accounts: {
      [machine.id]: machine,
      ...Object.fromEntries(accounts.map((account) => [account.id, account])),
    },
    accountOrder: [...base.accountOrder, ...accounts.map((account) => account.id)],
    limits: Object.fromEntries(
      Object.entries(limits).map(([id, list]) => [
        id,
        Object.fromEntries(list.map((each) => [each.limitType, each])),
      ]),
    ),
  };
}

function session(overrides: Partial<TerminalSession> = {}): TerminalSession {
  return {
    id: 't1',
    projectId: 'p1',
    directory: '/repos/shop',
    title: null,
    state: 'working',
    waiting: null,
    agents: [],
    startedAt: TEN_MINUTES_AGO,
    lastActivityAt: TEN_MINUTES_AGO,
    accountId: 'default',
    ...overrides,
  };
}

describe('why an account must be left', () => {
  it('room in every window is no reason', () => {
    expect(
      leaveReasonOf([limit('five_hour'), limit('seven_day')], { now: NOW, policy: POLICY }),
    ).toBeNull();
  });

  it('the 5-hour window at the threshold, the week reached, credits in use and any limit reached', () => {
    expect(leaveReasonOf([NEAR], { now: NOW, policy: POLICY })).toBe('session_near_limit');
    expect(leaveReasonOf([NEAR, WEEK_REACHED], { now: NOW, policy: POLICY })).toBe('weekly_limit');
    expect(
      leaveReasonOf([limit('five_hour', { usingOverage: true })], { now: NOW, policy: POLICY }),
    ).toBe('usage_credits');
    expect(leaveReasonOf([SESSION_REACHED], { now: NOW, policy: POLICY })).toBe('limit_reached');
  });

  it('a week close to the end is no reason: only reaching it is', () => {
    expect(
      leaveReasonOf([limit('seven_day', { utilization: 0.97 })], { now: NOW, policy: POLICY }),
    ).toBeNull();
  });

  it('a limit with no reset time holds the account for one hour, not for ever', () => {
    const noReset = limit('five_hour', {
      utilization: 1,
      status: 'rejected',
      resetsAt: null,
      observedAt: TEN_MINUTES_AGO,
    });
    expect(leaveReasonOf([noReset], { now: NOW, policy: POLICY })).toBe('limit_reached');
    expect(
      leaveReasonOf([noReset], { now: new Date('2026-11-25T16:00:00.000Z'), policy: POLICY }),
    ).toBeNull();
  });
});

describe('the account in use for a project', () => {
  it('is the first of the order that is on, may work on the project and has room', () => {
    expect(accountForProject(workspace(), { projectId: 'p1', now: NOW })?.id).toBe('default');
    expect(
      accountForProject(workspace({ default: [NEAR] }), { projectId: 'p1', now: NOW })?.id,
    ).toBe('personal');
    const off = workspace({ default: [NEAR] }, [{ ...personal, enabled: false }, spare]);
    expect(accountForProject(off, { projectId: 'p1', now: NOW })?.id).toBe('spare');
  });

  it('an account kept to other projects is not used, and none is used for a folder with no project', () => {
    const kept = workspace({ default: [SESSION_REACHED] }, [
      { ...personal, allowedProjectIds: ['p2'] },
    ]);
    expect(accountForProject(kept, { projectId: 'p1', now: NOW })).toBeNull();
    expect(accountForProject(kept, { projectId: 'p2', now: NOW })?.id).toBe('personal');
    expect(accountForProject(kept, { projectId: null, now: NOW })).toBeNull();
  });
});

describe('whether a session of the terminal must leave its account', () => {
  it('a session whose account has room stays, even when a preferred account has room again', () => {
    const state = workspace();
    expect(
      accountMoveFor(state, { session: session({ accountId: 'personal' }), now: NOW }),
    ).toBeNull();
  });

  it('near the session limit it moves to the next account at the end of the turn', () => {
    expect(
      accountMoveFor(workspace({ default: [NEAR] }), { session: session(), now: NOW }),
    ).toEqual({
      fromAccountId: 'default',
      toAccountId: 'personal',
      reason: 'session_near_limit',
      when: 'turn_end',
    });
  });

  it('a session that waits for the person or has a subagent running also waits for the turn to end', () => {
    const state = workspace({ default: [SESSION_REACHED] });
    expect(accountMoveFor(state, { session: session({ state: 'waiting' }), now: NOW })?.when).toBe(
      'turn_end',
    );
    const withAgent = session({ state: 'idle', agents: [{ id: 'a1', agentType: null }] });
    expect(accountMoveFor(state, { session: withAgent, now: NOW })?.when).toBe('turn_end');
  });

  it('an idle session moves now', () => {
    const state = workspace({ default: [NEAR] });
    expect(accountMoveFor(state, { session: session({ state: 'idle' }), now: NOW })?.when).toBe(
      'now',
    );
  });

  it('a session that failed moves now when its account is at the limit, not when it is only near', () => {
    expect(
      accountMoveFor(workspace({ default: [WEEK_REACHED] }), {
        session: session({ state: 'failed' }),
        now: NOW,
      }),
    ).toMatchObject({ reason: 'weekly_limit', when: 'now' });
    expect(
      accountMoveFor(workspace({ default: [NEAR] }), {
        session: session({ state: 'failed' }),
        now: NOW,
      })?.when,
    ).toBe('turn_end');
  });

  it('credits in use move the session too', () => {
    const state = workspace({ default: [limit('five_hour', { usingOverage: true })] });
    expect(accountMoveFor(state, { session: session({ state: 'idle' }), now: NOW })?.reason).toBe(
      'usage_credits',
    );
  });

  it('goes to the first account that has room, skipping one that also has none', () => {
    const state = workspace({ default: [NEAR], personal: [SESSION_REACHED] }, [personal, spare]);
    expect(accountMoveFor(state, { session: session(), now: NOW })?.toAccountId).toBe('spare');
  });

  it('is not moved with the switch off, with no other account for its project, or with no known account', () => {
    const near = workspace({ default: [NEAR] });
    const switchedOff = {
      ...near,
      settings: { ...near.settings, accountSwitching: { automatic: false, sessionThreshold: 0.9 } },
    };
    expect(accountMoveFor(switchedOff, { session: session(), now: NOW })).toBeNull();
    const kept = workspace({ default: [NEAR] }, [{ ...personal, allowedProjectIds: ['p2'] }]);
    expect(accountMoveFor(kept, { session: session(), now: NOW })).toBeNull();
    expect(accountMoveFor(near, { session: session({ accountId: null }), now: NOW })).toBeNull();
    expect(
      accountMoveFor(near, { session: session({ accountId: 'removed' }), now: NOW }),
    ).toBeNull();
  });
});

describe('every account at the limit', () => {
  it('is false with no live session, and while an account has room for each project in use', () => {
    const state = workspace({ default: [SESSION_REACHED] });
    expect(everyAccountAtLimit(state, NOW)).toBeNull();
    expect(everyAccountAtLimit({ ...state, terminals: { t1: session() } }, NOW)).toBeNull();
  });

  it('is true when no account has room for a project with a live session, with the time the first one comes back', () => {
    const later = limit('five_hour', {
      utilization: 1,
      status: 'rejected',
      resetsAt: IN_TWO_HOURS,
    });
    const state = {
      ...workspace({ default: [SESSION_REACHED], personal: [later, WEEK_REACHED] }),
      terminals: { t1: session() },
    };
    expect(everyAccountAtLimit(state, NOW)).toEqual({
      projectIds: ['p1'],
      firstBackAt: IN_ONE_HOUR,
    });
  });

  it('a project only some accounts may work on counts on those accounts alone', () => {
    const state = {
      ...workspace({ default: [SESSION_REACHED] }, [{ ...personal, allowedProjectIds: ['p2'] }]),
      terminals: { t1: session(), t2: session({ id: 't2', projectId: 'p2' }) },
    };
    expect(everyAccountAtLimit(state, NOW)).toEqual({
      projectIds: ['p1'],
      firstBackAt: IN_ONE_HOUR,
    });
  });

  it('is not said when no account could work at all: every one off, or nobody signed in', () => {
    const base = workspace({}, []);
    const off = {
      ...base,
      accounts: { default: { ...machine, enabled: false } },
      terminals: { t1: session() },
    };
    expect(everyAccountAtLimit(off, NOW)).toBeNull();
    const nobodyIn = {
      ...base,
      accounts: { default: DEFAULT_ACCOUNT },
      terminals: { t1: session() },
    };
    expect(everyAccountAtLimit(nobodyIn, NOW)).toBeNull();
    expect(accountForProject(nobodyIn, { projectId: 'p1', now: NOW })).toBeNull();
  });
});

describe('an account nobody signed into', () => {
  const unsigned: Account = { ...spare, id: 'unsigned', label: 'Unsigned', identity: null };

  it('is never the account in use, even with room and first in the order', () => {
    const state = workspace({}, [unsigned, personal]);
    state.accountOrder = ['unsigned', 'default', 'personal'];
    expect(accountForProject(state, { projectId: 'p1', now: NOW })?.id).toBe('default');
    const unsignedMachine = { ...state, accounts: { ...state.accounts, default: DEFAULT_ACCOUNT } };
    expect(accountForProject(unsignedMachine, { projectId: 'p1', now: NOW })?.id).toBe('personal');
  });

  it('is never where a session moves to', () => {
    const state = workspace({ default: [NEAR] }, [unsigned, personal]);
    state.accountOrder = ['default', 'unsigned', 'personal'];
    expect(
      accountMoveFor(state, {
        session: session({ accountId: 'default', state: 'idle' }),
        now: NOW,
      }),
    ).toMatchObject({ toAccountId: 'personal' });
    const onlyUnsigned = workspace({ default: [NEAR] }, [unsigned]);
    expect(
      accountMoveFor(onlyUnsigned, {
        session: session({ accountId: 'default', state: 'idle' }),
        now: NOW,
      }),
    ).toBeNull();
  });

  it('does not count as room when every signed-in account is at its limit, nor hide when one comes back', () => {
    const state = {
      ...workspace({ default: [SESSION_REACHED] }, [unsigned]),
      terminals: { t1: session() },
    };
    expect(everyAccountAtLimit(state, NOW)).toEqual({
      projectIds: ['p1'],
      firstBackAt: IN_ONE_HOUR,
    });
  });

  it('counts once its check found who is in', () => {
    const signed = { ...unsigned, identity: machine.identity };
    const state = {
      ...workspace({ default: [SESSION_REACHED] }, [signed]),
      terminals: { t1: session() },
    };
    expect(accountForProject(state, { projectId: 'p1', now: NOW })?.id).toBe('unsigned');
    expect(everyAccountAtLimit(state, NOW)).toBeNull();
  });
});
