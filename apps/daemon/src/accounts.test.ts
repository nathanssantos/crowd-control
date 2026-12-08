import { existsSync } from 'node:fs';
import { accountInUse } from '@crowd-control/core';
import { describe, expect, it } from 'vitest';
import { NotFound, Refused } from './errors.ts';
import { createTestBench, MACHINE_LOGIN, type TestBench } from './testing.ts';
import type { WorkspaceManager } from './workspace-manager.ts';

interface Setup {
  bench: TestBench;
  manager: WorkspaceManager;
  personalId: string;
  personalFolder: string;
}

function setup(): Setup {
  const bench = createTestBench();
  const manager = bench.newManager();
  const { account } = manager.addAccount('Personal');
  return { bench, manager, personalId: account.id, personalFolder: account.configDirectory ?? '' };
}

const company = {
  organization: 'Shop',
  plan: 'team',
  email: 'me@shop.test',
  authentication: null,
};

function window(utilization: number) {
  return { limitType: 'five_hour', label: null, utilization, resetsAt: '2026-11-25T16:00:00.000Z' };
}

describe('the accounts the service knows', () => {
  it('a new account gets its own folder and the command that signs in to it', () => {
    const bench = createTestBench();
    const manager = bench.newManager();
    const { account, loginCommand } = manager.addAccount('Personal');
    expect(account).toMatchObject({ label: 'Personal', enabled: true, identity: null });
    expect(existsSync(account.configDirectory ?? '')).toBe(true);
    expect(loginCommand).toBe(`CLAUDE_CONFIG_DIR='${account.configDirectory ?? ''}' claude`);
    expect(manager.snapshot().accountOrder).toEqual(['default', account.id]);
  });

  it('checking an account records who is signed in, with the e-mail masked', async () => {
    const { bench, manager, personalId, personalFolder } = setup();
    bench.fake.signedIn.set(personalFolder, {
      organization: 'Home of person@home.test',
      plan: 'max',
      email: 'person@home.test',
      authentication: null,
    });
    const { account } = await manager.checkAccount(personalId);
    expect(account.identity).toMatchObject({
      organization: 'Home of p•••@home.test',
      plan: 'max',
      email: 'p•••@home.test',
    });
    expect(JSON.stringify(bench.store.readAfter(0))).not.toContain('person@home.test');
  });

  it('an account nobody signed in to yet has no identity, and the command comes again', async () => {
    const { manager, personalId } = setup();
    const { account, loginCommand } = await manager.checkAccount(personalId);
    expect(account.identity).toBeNull();
    expect(loginCommand).toContain('CLAUDE_CONFIG_DIR=');
  });

  it('the account of the machine is asked about with no folder, and has no command to show', async () => {
    const { bench, manager } = setup();
    bench.fake.signedIn.set(MACHINE_LOGIN, company);
    const { account, loginCommand } = await manager.checkAccount('default');
    expect(account.identity).toMatchObject({ organization: 'Shop', plan: 'team' });
    expect(loginCommand).toBeNull();
    expect(bench.fake.asked).toEqual([null]);
  });

  it('the account of the machine is never removed, and one account always stays enabled', () => {
    const { manager, personalId } = setup();
    expect(() => {
      manager.removeAccount('default');
    }).toThrow(Refused);
    manager.updateAccount(personalId, { enabled: false });
    expect(() => manager.updateAccount('default', { enabled: false })).toThrow(Refused);
  });

  it('removing an account deletes its folder and takes it out of the order', () => {
    const { manager, personalId, personalFolder } = setup();
    manager.removeAccount(personalId);
    expect(existsSync(personalFolder)).toBe(false);
    expect(manager.snapshot().accountOrder).toEqual(['default']);
  });

  it('an account the service does not know is not found', async () => {
    const { manager } = setup();
    await expect(manager.checkAccount('nobody')).rejects.toBeInstanceOf(NotFound);
    expect(() => manager.updateAccount('nobody', { label: 'X' })).toThrow(NotFound);
  });

  it('the label, the projects it may run and the order are kept as the person set them', () => {
    const { manager, personalId } = setup();
    manager.updateAccount(personalId, { label: 'Home', allowedProjectIds: ['p1'] });
    expect(manager.orderAccounts([personalId, 'default'])).toEqual([personalId, 'default']);
    expect(manager.snapshot().accounts[personalId]).toMatchObject({
      label: 'Home',
      allowedProjectIds: ['p1'],
    });
  });
});

describe('how much of the plan each account used', () => {
  it('checking an account also records the usage of its plan', async () => {
    const { bench, manager } = setup();
    bench.fake.signedIn.set(MACHINE_LOGIN, company);
    bench.fake.usage.set(MACHINE_LOGIN, [window(0.42)]);
    await manager.checkAccount('default');
    expect(manager.snapshot().limits.default?.five_hour).toMatchObject({
      status: 'allowed',
      utilization: 0.42,
    });
  });

  it('checking again with nothing changed records nothing new', async () => {
    const { bench, manager } = setup();
    bench.fake.signedIn.set(MACHINE_LOGIN, company);
    bench.fake.usage.set(MACHINE_LOGIN, [window(0.42)]);
    await manager.checkAccount('default');
    const eventsBefore = bench.store.lastEventId();
    await manager.checkAccount('default');
    expect(bench.store.lastEventId()).toBe(eventsBefore);
    bench.fake.usage.set(MACHINE_LOGIN, [window(0.5)]);
    await manager.checkAccount('default');
    expect(bench.store.lastEventId()).toBe(eventsBefore + 1);
  });

  it('a window the plan no longer reports leaves the account, even with the others unchanged', async () => {
    const { bench, manager } = setup();
    const week = { ...window(0.1), limitType: 'seven_day' };
    bench.fake.signedIn.set(MACHINE_LOGIN, company);
    bench.fake.usage.set(MACHINE_LOGIN, [window(0.9), week]);
    await manager.checkAccount('default');
    bench.fake.usage.set(MACHINE_LOGIN, [week]);
    await manager.checkAccount('default');
    expect(Object.keys(manager.snapshot().limits.default ?? {})).toEqual(['seven_day']);
  });

  it('the usage read moves the account in use off an account near its limit', async () => {
    const { bench, manager, personalId } = setup();
    bench.fake.signedIn.set(MACHINE_LOGIN, company);
    bench.fake.usage.set(MACHINE_LOGIN, [window(0.95)]);
    await manager.refreshAccounts();
    expect(accountInUse(manager.snapshot(), new Date('2026-11-25T12:30:00.000Z'))?.id).toBe(
      personalId,
    );
  });

  it('refreshing skips an account that is turned off, and a failing check does not stop the others', async () => {
    const { bench, manager, personalId, personalFolder } = setup();
    manager.updateAccount(personalId, { enabled: false });
    bench.fake.signedIn.set(personalFolder, { ...company, plan: 'max' });
    bench.fake.signedIn.set(MACHINE_LOGIN, company);
    await manager.refreshAccounts();
    const { accounts } = manager.snapshot();
    expect(accounts.default?.identity).toMatchObject({ plan: 'team' });
    expect(accounts[personalId]?.identity).toBeNull();
  });
});
