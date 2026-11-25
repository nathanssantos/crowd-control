import { type Account, DEFAULT_ACCOUNT, DEFAULT_SESSION_THRESHOLD } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { accountInUse, availabilityOf, pickAccount, pickAccountFor } from './accounts.ts';
import {
  emptyWorkspace,
  type SessionSummary,
  type UsageLimit,
  type WorkspaceState,
} from './workspace.ts';

function sessionOn(accountId: string): SessionSummary {
  return {
    id: 's1',
    projectId: 'p1',
    title: 'Shop',
    main: true,
    state: 'idle',
    startedAt: '2026-11-25T14:00:00.000Z',
    lastActivityAt: '2026-11-25T14:30:00.000Z',
    claudeSessionId: null,
    model: null,
    effort: null,
    permissionMode: null,
    authentication: null,
    costUsd: 0,
    preview: '',
    runningAgentIds: [],
    runningBackgroundIds: [],
    rateLimit: null,
    accountId,
    forkOnResume: false,
    profile: null,
    chosenModel: null,
    chosenEffort: null,
    estimate: null,
  };
}

const NOW = new Date('2026-11-25T15:00:00.000Z');
const IN_ONE_HOUR = '2026-11-25T16:00:00.000Z';
const IN_THREE_DAYS = '2026-11-28T16:00:00.000Z';
const AN_HOUR_AGO = '2026-11-25T14:00:00.000Z';
const POLICY = { sessionThreshold: DEFAULT_SESSION_THRESHOLD };

function limit(limitType: string, extra: Partial<UsageLimit> = {}): UsageLimit {
  return {
    limitType,
    status: 'allowed',
    utilization: 0.2,
    resetsAt: IN_ONE_HOUR,
    usingOverage: false,
    observedAt: AN_HOUR_AGO,
    ...extra,
  };
}

const COMPANY = { id: 'company', enabled: true };
const PERSONAL = { id: 'personal', enabled: true };

describe('whether an account can take the next turn', () => {
  it('an account with no reading, or with room in every limit, is available', () => {
    expect(availabilityOf([], NOW, POLICY)).toEqual({ state: 'available' });
    expect(availabilityOf([limit('five_hour'), limit('seven_day')], NOW, POLICY)).toEqual({
      state: 'available',
    });
  });

  it('a session limit at the threshold, or warned by the engine, is near the limit', () => {
    expect(availabilityOf([limit('five_hour', { utilization: 0.9 })], NOW, POLICY)).toEqual({
      state: 'near_limit',
      limitType: 'five_hour',
      resetsAt: IN_ONE_HOUR,
    });
    expect(
      availabilityOf(
        [limit('five_hour', { status: 'allowed_warning', utilization: null })],
        NOW,
        POLICY,
      ).state,
    ).toBe('near_limit');
  });

  it('a weekly limit close to the end does not move the account: only reaching it does', () => {
    const warned = limit('seven_day', {
      status: 'allowed_warning',
      utilization: 0.97,
      resetsAt: IN_THREE_DAYS,
    });
    expect(availabilityOf([warned], NOW, POLICY)).toEqual({ state: 'available' });
    const reached = limit('seven_day', {
      status: 'rejected',
      utilization: 1,
      resetsAt: IN_THREE_DAYS,
    });
    expect(availabilityOf([reached], NOW, POLICY)).toEqual({
      state: 'exhausted',
      limitType: 'seven_day',
      resetsAt: IN_THREE_DAYS,
    });
  });

  it('an account running on extra usage counts as past its limit', () => {
    expect(availabilityOf([limit('five_hour', { usingOverage: true })], NOW, POLICY).state).toBe(
      'exhausted',
    );
  });

  it('with two limits reached, the account comes back when the later one resets', () => {
    const availability = availabilityOf(
      [
        limit('five_hour', { status: 'rejected' }),
        limit('seven_day', { status: 'rejected', resetsAt: IN_THREE_DAYS }),
      ],
      NOW,
      POLICY,
    );
    expect(availability).toMatchObject({ limitType: 'seven_day', resetsAt: IN_THREE_DAYS });
  });

  it('a limit reached with no reset time holds the account for one hour, not for ever', () => {
    const reached = [
      limit('five_hour', { status: 'rejected', resetsAt: null, observedAt: AN_HOUR_AGO }),
    ];
    const justBefore = new Date('2026-11-25T14:59:00.000Z');
    expect(availabilityOf(reached, justBefore, POLICY).state).toBe('exhausted');
    expect(availabilityOf(reached, NOW, POLICY)).toEqual({ state: 'available' });
  });

  it('a limit whose window already reset no longer holds the account', () => {
    expect(
      availabilityOf(
        [limit('five_hour', { status: 'rejected', resetsAt: AN_HOUR_AGO })],
        NOW,
        POLICY,
      ),
    ).toEqual({ state: 'available' });
  });
});

describe('which account takes the next turn', () => {
  it('the first account of the order, while it has room', () => {
    expect(pickAccount([COMPANY, PERSONAL], {}, NOW, POLICY)).toMatchObject({
      accountId: 'company',
      everyAccountExhausted: false,
    });
  });

  it('the next one when the first is near its session limit or past a limit', () => {
    const near = { company: [limit('five_hour', { utilization: 0.95 })] };
    expect(pickAccount([COMPANY, PERSONAL], near, NOW, POLICY)?.accountId).toBe('personal');
    const reached = {
      company: [limit('seven_day', { status: 'rejected', resetsAt: IN_THREE_DAYS })],
    };
    expect(pickAccount([COMPANY, PERSONAL], reached, NOW, POLICY)?.accountId).toBe('personal');
  });

  it('back to the first one once its window reset', () => {
    const reached = { company: [limit('five_hour', { status: 'rejected' })] };
    const later = new Date('2026-11-25T16:00:01.000Z');
    expect(pickAccount([COMPANY, PERSONAL], reached, later, POLICY)?.accountId).toBe('company');
  });

  it('an account near its limit is still better than one past its limit', () => {
    const limits = {
      company: [limit('five_hour', { utilization: 0.95 })],
      personal: [limit('five_hour', { status: 'rejected' })],
    };
    expect(pickAccount([COMPANY, PERSONAL], limits, NOW, POLICY)).toMatchObject({
      accountId: 'company',
      availability: { state: 'near_limit' },
    });
  });

  it('with every account past a limit, the one that comes back first, and it says so', () => {
    const limits = {
      company: [limit('seven_day', { status: 'rejected', resetsAt: IN_THREE_DAYS })],
      personal: [limit('five_hour', { status: 'rejected', resetsAt: IN_ONE_HOUR })],
    };
    expect(pickAccount([COMPANY, PERSONAL], limits, NOW, POLICY)).toMatchObject({
      accountId: 'personal',
      everyAccountExhausted: true,
    });
  });

  it('a disabled account is never picked, and with none enabled there is no pick', () => {
    const off = { ...COMPANY, enabled: false };
    expect(pickAccount([off, PERSONAL], {}, NOW, POLICY)?.accountId).toBe('personal');
    expect(pickAccount([off], {}, NOW, POLICY)).toBeNull();
  });
});

describe('which account takes the next turn of a project', () => {
  const personal: Account = {
    ...DEFAULT_ACCOUNT,
    id: 'personal',
    label: 'Personal',
    configDirectory: '/accounts/personal',
  };

  function workspaceWith(account: Account, reached: boolean): WorkspaceState {
    const base = emptyWorkspace();
    return {
      ...base,
      accounts: { ...base.accounts, [account.id]: account },
      accountOrder: [...base.accountOrder, account.id],
      limits: reached ? { default: { five_hour: limit('five_hour', { status: 'rejected' }) } } : {},
    };
  }

  it('the account of the machine comes first out of the box', () => {
    expect(pickAccountFor(workspaceWith(personal, false), 'p1', NOW)?.accountId).toBe('default');
  });

  it('the next account takes over when the first reached a limit', () => {
    expect(pickAccountFor(workspaceWith(personal, true), 'p1', NOW)?.accountId).toBe('personal');
  });

  it('an account kept away from a project is not picked for it, even with the first one past its limit', () => {
    const onlyOther = { ...personal, allowedProjectIds: ['p2'] };
    expect(pickAccountFor(workspaceWith(onlyOther, true), 'p1', NOW)).toMatchObject({
      accountId: 'default',
      everyAccountExhausted: true,
    });
    expect(pickAccountFor(workspaceWith(onlyOther, true), 'p2', NOW)?.accountId).toBe('personal');
  });

  it('the threshold of the settings decides what near the limit means', () => {
    const state = {
      ...workspaceWith(personal, false),
      limits: { default: { five_hour: limit('five_hour', { utilization: 0.8 }) } },
    };
    expect(pickAccountFor(state, 'p1', NOW)?.accountId).toBe('default');
    const strict = {
      ...state,
      settings: {
        ...state.settings,
        accountSwitching: { automatic: true, sessionThreshold: 0.75 },
      },
    };
    expect(pickAccountFor(strict, 'p1', NOW)?.accountId).toBe('personal');
  });
});

describe('the account in use right now', () => {
  const personal: Account = {
    ...DEFAULT_ACCOUNT,
    id: 'personal',
    label: 'Personal',
    configDirectory: '/accounts/personal',
  };

  function workspaceWithBoth(): WorkspaceState {
    const base = emptyWorkspace();
    return {
      ...base,
      accounts: { ...base.accounts, personal },
      accountOrder: ['default', 'personal'],
    };
  }

  it('with nothing working, it is the account the next request would take', () => {
    expect(accountInUse(workspaceWithBoth(), NOW)?.id).toBe('default');
    const reached = {
      ...workspaceWithBoth(),
      limits: { default: { five_hour: limit('five_hour', { status: 'rejected' }) } },
    };
    expect(accountInUse(reached, NOW)?.id).toBe('personal');
  });

  it('with a session working, it is the account that session runs on', () => {
    const base = workspaceWithBoth();
    const state: WorkspaceState = {
      ...base,
      sessions: {
        s1: {
          ...sessionOn('personal'),
          state: 'working',
        },
      },
    };
    expect(accountInUse(state, NOW)?.id).toBe('personal');
  });
});
