import { applyToWorkspace, emptyWorkspace, waitingTerminals } from '@crowd-control/core';
import type { DomainEvent } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { envelopes } from '../testing/fixtures.ts';
import { createDemoFleet, demoFleetPrelude } from './demoFleet.ts';
import { demoPrelude, LOJA_PROJECT_ID } from './demoScript.ts';

function demo() {
  const events: DomainEvent[] = [
    ...demoPrelude('2026-11-25T12:00:00.000Z'),
    ...demoFleetPrelude(Date.parse('2026-11-25T12:00:00.000Z')),
  ];
  const workspace = () => envelopes(events).reduce(applyToWorkspace, emptyWorkspace());
  let id = 0;
  const fleet = createDemoFleet({
    record: (event) => {
      events.push(event);
    },
    workspace,
    nextId: (prefix) => `${prefix}-${String(++id)}`,
    wait: () => Promise.resolve(),
  });
  return { fleet, workspace };
}

describe('the fleet of the demonstration', () => {
  it('has a terminal that asks, a stopped session and heavy work in line', () => {
    const state = demo().workspace();
    expect(waitingTerminals(state)).toHaveLength(1);
    expect(Object.values(state.sessions).map((session) => session.state)).toContain('stopped');
    expect(Object.values(state.heavyWork).map((work) => work.state)).toEqual([
      'running',
      'waiting',
    ]);
  });

  it('the hooks are written and undone, only over what was shown', async () => {
    const { fleet } = demo();
    const { fingerprint } = await fleet.observation();
    const installed = await fleet.installObservation(fingerprint);
    expect(installed.state).toBe('installed');
    await expect(fleet.uninstallObservation(fingerprint)).rejects.toThrow();
    expect((await fleet.uninstallObservation(installed.fingerprint)).state).toBe('not_installed');
  });

  it('a stopped session works again after it is resumed', async () => {
    const { fleet, workspace } = demo();
    await fleet.resumeSession('session-estoque-etiquetas');
    expect(workspace().sessions['session-estoque-etiquetas']?.state).toBe('working');
  });

  it('a cleaned worktree leaves the list and the next plan', async () => {
    const { fleet } = demo();
    const goes = (await fleet.prunePlan(LOJA_PROJECT_ID)).decisions
      .filter((decision) => decision.action !== 'keep')
      .map((decision) => decision.path);
    await fleet.prune(LOJA_PROJECT_ID, goes);
    const left = (await fleet.worktrees(LOJA_PROJECT_ID)).worktrees.map(({ path }) => path);
    expect(left.some((path) => goes.includes(path))).toBe(false);
    expect((await fleet.prunePlan(LOJA_PROJECT_ID)).decisions).toHaveLength(1);
  });

  it('a session opens in a worktree, and a conversation of the terminal is read', async () => {
    const { fleet, workspace } = demo();
    const { sessionId } = await fleet.openSession(LOJA_PROJECT_ID, '/home/dev/projetos/loja-frete');
    expect(workspace().sessions[sessionId]?.directory).toBe('/home/dev/projetos/loja-frete');
    expect(await fleet.terminalEvents('terminal-loja-cupom')).toHaveLength(2);
    await expect(fleet.terminalEvents('nope')).rejects.toThrow();
  });
});
