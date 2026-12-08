import type { Account, DomainEvent, Pending, Project } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { envelopes, FIXTURE_TIME } from './fixtures.ts';
import { emptyAssistantView } from './assistant.ts';
import { accountForProject } from './accounts.ts';
import {
  accountsInOrder,
  applyToWorkspace,
  dismissedPendings,
  emptyWorkspace,
  limitsInEffect,
  panelWaiting,
  pendingsInOrder,
  waitingCount,
  waitingSignature,
} from './workspace.ts';

const project: Project = { id: 'p1', name: 'Shop', path: '/repos/shop', createdAt: FIXTURE_TIME };
const registered: DomainEvent = { type: 'project.registered', payload: { project } };

function workspaceAfter(events: DomainEvent[]) {
  return envelopes('workspace', events).reduce(applyToWorkspace, emptyWorkspace());
}

const personal: Account = {
  id: 'personal',
  label: 'Personal',
  configDirectory: '/accounts/personal',
  enabled: true,
  allowedProjectIds: null,
  identity: null,
};

function saved(account: Account): DomainEvent {
  return { type: 'account.saved', payload: { account } };
}

interface WindowRead {
  limitType: string;
  utilization: number;
  label?: string | null;
}

function readAll(windows: WindowRead[], accountId = 'default'): DomainEvent {
  return {
    type: 'account.usage_read',
    payload: {
      accountId,
      windows: windows.map(({ limitType, utilization, label = null }) => ({
        limitType,
        label,
        utilization,
        resetsAt: '2026-11-25T16:00:00.000Z',
      })),
    },
  };
}

function read(
  utilization: number,
  limitType = 'five_hour',
  label: string | null = null,
  accountId = 'default',
): DomainEvent {
  return readAll([{ limitType, utilization, label }], accountId);
}

const thread: Pending = {
  id: 'code:open_threads:456',
  projectId: 'p1',
  source: 'code',
  kind: 'open_threads',
  reference: '#456',
  title: 'feat: supplier form',
  url: 'https://example.test/pull/456',
  count: 2,
  detail: null,
  stale: false,
};

describe('a new workspace', () => {
  it('alerts the person, has the account of the machine and an assistant not started yet', () => {
    expect(emptyWorkspace()).toEqual({
      lastEventId: 0,
      settings: { alertsEnabled: true },
      projects: {},
      accounts: {
        default: {
          id: 'default',
          label: '',
          configDirectory: null,
          enabled: true,
          allowedProjectIds: null,
          identity: null,
        },
      },
      accountOrder: ['default'],
      pendings: {},
      dismissed: {},
      limits: {},
      terminals: {},
      assistant: emptyAssistantView(),
    });
  });

  it('changed settings replace the previous ones', () => {
    const state = workspaceAfter([
      {
        type: 'workspace.settings_changed',
        payload: { settings: { alertsEnabled: false, sourceWatchMinutes: 0 } },
      },
    ]);
    expect(state.settings).toEqual({ alertsEnabled: false, sourceWatchMinutes: 0 });
  });

  it('an event that changes nothing here still moves the last event seen', () => {
    const state = workspaceAfter([
      registered,
      {
        type: 'setup.saved',
        payload: { projectId: 'p1', what: 'key', name: 'TOKEN', file: '.env.local' },
      },
    ]);
    expect(state.lastEventId).toBe(2);
    expect(state.projects).toEqual({ p1: project });
  });
});

describe('removing a project', () => {
  it('takes its pending items, keeps its terminal sessions without a project, and leaves the other projects alone', () => {
    const other: Project = { ...project, id: 'p2', name: 'Stock', path: '/repos/stock' };
    const session = {
      id: 't1',
      projectId: 'p1',
      directory: '/repos/shop',
      title: null,
      state: 'idle' as const,
      waiting: null,
      agents: [],
      startedAt: FIXTURE_TIME,
      lastActivityAt: FIXTURE_TIME,
    };
    const state = workspaceAfter([
      registered,
      { type: 'project.registered', payload: { project: other } },
      { type: 'pendings.changed', payload: { projectId: 'p1', pendings: [thread] } },
      {
        type: 'pendings.changed',
        payload: { projectId: 'p2', pendings: [{ ...thread, projectId: 'p2' }] },
      },
      { type: 'terminal.session_seen', payload: { session } },
      { type: 'project.removed', payload: { projectId: 'p1' } },
    ]);
    expect(Object.keys(state.projects)).toEqual(['p2']);
    expect(Object.keys(state.pendings)).toEqual(['p2']);
    expect(state.terminals.t1?.projectId).toBeNull();
  });
});

describe('the accounts', () => {
  it('out of the box there is the account of the machine, first in the order', () => {
    expect(accountsInOrder(emptyWorkspace()).map((account) => account.id)).toEqual(['default']);
  });

  it('a saved account goes to the end of the order, and saving it again keeps its place', () => {
    const state = workspaceAfter([saved(personal), saved({ ...personal, label: 'Mine' })]);
    expect(accountsInOrder(state).map((account) => [account.id, account.label])).toEqual([
      ['default', ''],
      ['personal', 'Mine'],
    ]);
  });

  it('the order is the one the person set, and an account left out of it keeps its place after', () => {
    const state = workspaceAfter([
      saved(personal),
      { type: 'accounts.ordered', payload: { accountIds: ['personal', 'gone'] } },
    ]);
    expect(state.accountOrder).toEqual(['personal', 'default']);
  });

  it('a removed account leaves the order and takes its usage readings, but the machine one stays', () => {
    const state = workspaceAfter([
      saved(personal),
      read(0.3, 'five_hour', null, 'personal'),
      { type: 'account.removed', payload: { accountId: 'personal' } },
      { type: 'account.removed', payload: { accountId: 'default' } },
    ]);
    expect(state.accountOrder).toEqual(['default']);
    expect(state.limits).toEqual({});
  });
});

describe('the usage of the plan, read for an account', () => {
  it('each window of the reading is recorded, with room or reached by the number itself', () => {
    const state = workspaceAfter([
      readAll([
        { limitType: 'five_hour', utilization: 0.42 },
        { limitType: 'model:Fable', utilization: 1, label: 'Fable' },
      ]),
    ]);
    expect(state.limits.default?.five_hour).toMatchObject({ status: 'allowed', utilization: 0.42 });
    expect(state.limits.default?.['model:Fable']).toMatchObject({
      status: 'rejected',
      utilization: 1,
      label: 'Fable',
    });
  });

  it('a new reading replaces the one before for the same window', () => {
    const state = workspaceAfter([read(1), read(0.05)]);
    expect(state.limits.default?.five_hour).toMatchObject({ status: 'allowed', utilization: 0.05 });
  });

  it('a reading for an account the workspace does not have is ignored', () => {
    const state = workspaceAfter([
      { type: 'account.usage_read', payload: { accountId: 'gone', windows: [] } },
    ]);
    expect(state.limits).toEqual({});
  });

  const company = {
    organization: 'Shop',
    plan: 'team',
    email: 'm•••@shop.test',
    authentication: null,
    checkedAt: FIXTURE_TIME,
  };

  function machineAccount(): Account {
    const machine = emptyWorkspace().accounts.default;
    if (!machine) throw new Error('the machine account is missing');
    return machine;
  }

  it('a window the new reading no longer has stops counting, and the account has room again', () => {
    const state = workspaceAfter([
      saved({ ...machineAccount(), identity: company }),
      readAll([
        { limitType: 'five_hour', utilization: 0.9 },
        { limitType: 'seven_day', utilization: 0.77 },
      ]),
      readAll([{ limitType: 'seven_day', utilization: 0 }]),
    ]);
    expect(Object.keys(state.limits.default ?? {})).toEqual(['seven_day']);
    expect(
      accountForProject(state, { projectId: null, now: new Date('2026-11-25T15:00:00.000Z') })?.id,
    ).toBe('default');
  });

  it('another person signed in to the same folder takes the usage of the one before away', () => {
    const home = { ...company, organization: 'Home', plan: 'max', email: 'p•••@home.test' };
    const machine = machineAccount();
    const checkedAgain = workspaceAfter([
      saved({ ...machine, identity: company }),
      read(0.9),
      saved({ ...machine, identity: { ...company, checkedAt: '2026-11-25T15:00:00.000Z' } }),
    ]);
    const signedInAgain = workspaceAfter([
      saved({ ...machine, identity: company }),
      read(0.9),
      saved({ ...machine, identity: home }),
    ]);
    expect(checkedAgain.limits.default?.five_hour).toMatchObject({ utilization: 0.9 });
    expect(signedInAgain.limits.default).toBeUndefined();
  });

  it('a window that already reset is no longer in effect', () => {
    const state = workspaceAfter([
      readAll([
        { limitType: 'five_hour', utilization: 0.42 },
        { limitType: 'seven_day', utilization: 0.1 },
      ]),
    ]);
    expect(
      limitsInEffect(state, {
        accountId: 'default',
        now: new Date('2026-11-25T15:00:00.000Z'),
      }).map((limit) => limit.limitType),
    ).toEqual(['five_hour', 'seven_day']);
    expect(
      limitsInEffect(state, { accountId: 'default', now: new Date('2026-11-25T17:00:00.000Z') }),
    ).toEqual([]);
  });
});

describe('what waits for the person', () => {
  it('the pending items of a project are the last ones the service found, and they replace the earlier ones', () => {
    const state = workspaceAfter([
      registered,
      { type: 'pendings.changed', payload: { projectId: 'p1', pendings: [thread] } },
      {
        type: 'pendings.changed',
        payload: { projectId: 'p1', pendings: [{ ...thread, count: 1 }] },
      },
    ]);
    expect(pendingsInOrder(state)).toEqual([{ ...thread, count: 1 }]);
    expect(waitingCount(state)).toBe(1);
  });

  it('the pending items of an unknown project are ignored', () => {
    const state = workspaceAfter([
      { type: 'pendings.changed', payload: { projectId: 'nope', pendings: [thread] } },
    ]);
    expect(state.pendings).toEqual({});
  });

  it('an account nobody signed in to waits, and stops waiting once it has an identity or is turned off', () => {
    expect(panelWaiting(workspaceAfter([saved(personal)]))).toEqual([
      {
        kind: 'account_signed_out',
        id: 'account_signed_out:personal',
        accountId: 'personal',
        label: 'Personal',
      },
    ]);
    const signedIn = {
      ...personal,
      identity: {
        organization: null,
        plan: 'max',
        email: null,
        authentication: null,
        checkedAt: FIXTURE_TIME,
      },
    };
    expect(panelWaiting(workspaceAfter([saved(signedIn)]))).toEqual([]);
    expect(panelWaiting(workspaceAfter([saved({ ...personal, enabled: false })]))).toEqual([]);
  });

  it('the account of the machine never asks for a sign-in', () => {
    expect(panelWaiting(emptyWorkspace())).toEqual([]);
  });

  it('an account waiting for a sign-in is counted, and leaves the count once marked as handled', () => {
    const before = workspaceAfter([saved(personal)]);
    expect(waitingCount(before)).toBe(1);
    const key = 'account_signed_out:personal';
    const state = workspaceAfter([
      saved(personal),
      {
        type: 'waiting.dismissed',
        payload: { key, signature: waitingSignature(before, key) ?? '' },
      },
    ]);
    expect(waitingCount(state)).toBe(0);
    const renamed = workspaceAfter([
      saved(personal),
      {
        type: 'waiting.dismissed',
        payload: { key, signature: waitingSignature(before, key) ?? '' },
      },
      saved({ ...personal, label: 'Home' }),
    ]);
    expect(panelWaiting(renamed).map((waiting) => waiting.label)).toEqual(['Home']);
  });
});

describe('what the person marks as handled in the waiting list', () => {
  const project: DomainEvent = {
    type: 'project.registered',
    payload: { project: { id: 'p1', name: 'Shop', path: '/repos/shop', createdAt: FIXTURE_TIME } },
  };

  function review(parts: Partial<Pending> = {}): Pending {
    return {
      id: 'code:review_requested:shop:7',
      projectId: 'p1',
      source: 'code',
      kind: 'review_requested',
      reference: '#7',
      title: 'Add the discount',
      url: 'https://code.test/7',
      count: null,
      detail: null,
      stale: false,
      ...parts,
    };
  }

  function found(...pendings: Pending[]): DomainEvent {
    return { type: 'pendings.changed', payload: { projectId: 'p1', pendings } };
  }

  function dismissed(state: ReturnType<typeof workspaceAfter>, key: string): DomainEvent {
    return {
      type: 'waiting.dismissed',
      payload: { key, signature: waitingSignature(state, key) ?? '' },
    };
  }

  const key = 'p1:code:review_requested:shop:7';

  it('leaves the list and the count, and is kept apart to be brought back', () => {
    const before = workspaceAfter([project, found(review())]);
    const state = workspaceAfter([project, found(review()), dismissed(before, key)]);
    expect(pendingsInOrder(state)).toEqual([]);
    expect(waitingCount(state)).toBe(0);
    expect(dismissedPendings(state)).toEqual([review()]);
    const restored = workspaceAfter([
      project,
      found(review()),
      dismissed(before, key),
      { type: 'waiting.restored', payload: { key } },
    ]);
    expect(pendingsInOrder(restored)).toEqual([review()]);
  });

  it('comes back by itself when it changes, for example with more open threads', () => {
    const before = workspaceAfter([project, found(review({ count: 1 }))]);
    const state = workspaceAfter([
      project,
      found(review({ count: 1 })),
      dismissed(before, key),
      found(review({ count: 2 })),
    ]);
    expect(pendingsInOrder(state).map((pending) => pending.count)).toEqual([2]);
  });

  it('a source that failed to answer does not bring it back', () => {
    const before = workspaceAfter([project, found(review())]);
    const state = workspaceAfter([
      project,
      found(review()),
      dismissed(before, key),
      found(review({ stale: true })),
    ]);
    expect(pendingsInOrder(state)).toEqual([]);
  });

  it('gone from the source, it is forgotten: the same item later waits again', () => {
    const before = workspaceAfter([project, found(review())]);
    const state = workspaceAfter([
      project,
      found(review()),
      dismissed(before, key),
      found(),
      found(review()),
    ]);
    expect(pendingsInOrder(state)).toEqual([review()]);
  });

  it('an item that is not in the list has no signature to dismiss', () => {
    expect(waitingSignature(workspaceAfter([project]), 'p1:nothing')).toBeNull();
  });
});
