import type { HeavyWork } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { createHeavyWorkGate } from './heavy-work-gate.ts';

function work(toolUseId: string, resources: string[], sessionId = 's1'): HeavyWork {
  return {
    toolUseId,
    sessionId,
    projectId: 'p1',
    agentId: null,
    label: toolUseId,
    command: toolUseId,
    resources,
  };
}

function bench() {
  const log: string[] = [];
  const entered: string[] = [];
  const gate = createHeavyWorkGate({
    onQueued: (item) => log.push(`queued ${item.toolUseId}`),
    onStarted: (item) => log.push(`started ${item.toolUseId}`),
    onFinished: (item) => log.push(`finished ${item.toolUseId}`),
  });
  const enter = (item: HeavyWork, signal = new AbortController().signal) =>
    gate.enter(item, signal).then(() => entered.push(item.toolUseId));
  return { gate, log, entered, enter };
}

const settled = () => new Promise((resolve) => setImmediate(resolve));

describe('heavy work on one machine', () => {
  it('two commands that need the same thing run one after the other', async () => {
    const { gate, log, entered, enter } = bench();
    void enter(work('gate-shop', ['machine']));
    void enter(work('gate-stock', ['machine'], 's2'));
    await settled();
    expect(entered).toEqual(['gate-shop']);
    gate.leave('gate-shop');
    await settled();
    expect(entered).toEqual(['gate-shop', 'gate-stock']);
    expect(log).toEqual([
      'started gate-shop',
      'queued gate-stock',
      'finished gate-shop',
      'started gate-stock',
    ]);
  });

  it('two commands that need different things run together', async () => {
    const { entered, enter } = bench();
    void enter(work('smoke', ['port-8099']));
    void enter(work('build', ['port-5433']));
    await settled();
    expect(entered).toEqual(['smoke', 'build']);
  });

  it('who arrived first goes first, even when a later one would fit', async () => {
    const { gate, entered, enter } = bench();
    void enter(work('a', ['port-1']));
    void enter(work('b', ['port-1', 'port-2']));
    void enter(work('c', ['port-2']));
    await settled();
    expect(entered).toEqual(['a']);
    gate.leave('a');
    await settled();
    expect(entered).toEqual(['a', 'b']);
    gate.leave('b');
    await settled();
    expect(entered).toEqual(['a', 'b', 'c']);
  });

  it('a later one that collides with nobody ahead does not wait', async () => {
    const { entered, enter } = bench();
    void enter(work('a', ['port-1']));
    void enter(work('b', ['port-1']));
    void enter(work('c', ['port-9']));
    await settled();
    expect(entered).toEqual(['a', 'c']);
  });

  it('one that gave up leaves the line and lets the next one in', async () => {
    const { gate, log, entered, enter } = bench();
    const giveUp = new AbortController();
    void enter(work('a', ['port-1']));
    void enter(work('b', ['port-1']), giveUp.signal);
    void enter(work('c', ['port-1']));
    giveUp.abort();
    gate.leave('a');
    await settled();
    expect(log).toContain('finished b');
    expect(log.filter((line) => line === 'started b')).toEqual([]);
    expect(entered).toContain('c');
  });

  it('a session that closed gives back everything it held and everything it waited for', async () => {
    const { gate, entered, enter } = bench();
    void enter(work('a', ['port-1'], 's1'));
    void enter(work('b', ['port-1'], 's1'));
    void enter(work('c', ['port-1'], 's2'));
    gate.leaveAllOf('s1');
    await settled();
    expect(gate.heldBy('s1')).toEqual([]);
    expect(gate.holds('c')).toBe(true);
    expect(entered).toContain('c');
  });

  it('leaving what is not held does nothing', () => {
    const { gate, log } = bench();
    expect(gate.leave('nobody')).toBeNull();
    expect(log).toEqual([]);
  });
});
