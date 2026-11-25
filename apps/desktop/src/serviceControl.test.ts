import { describe, expect, it } from 'vitest';
import {
  createServiceControl,
  type ProbeAnswer,
  type ServiceChild,
  type ServiceControlOptions,
  type ServiceState,
} from './serviceControl.ts';

interface Bench {
  options: ServiceControlOptions;
  states: ServiceState[];
  children: { pid: number; signals: string[]; exit: () => void }[];
  answer: (next: ProbeAnswer) => void;
  record: (pid: number | null, port?: number) => void;
  alive: Set<number>;
}

function bench(): Bench {
  let answer: ProbeAnswer = 'silent';
  let record: { pid: number; port: number } | null = null;
  const states: ServiceState[] = [];
  const children: Bench['children'] = [];
  const alive = new Set<number>();
  let nextPid = 100;
  const result: Bench = {
    states,
    children,
    alive,
    answer: (next) => {
      answer = next;
    },
    record: (pid, port = 4317) => {
      record = pid === null ? null : { pid, port };
    },
    options: {
      port: 4317,
      launch: (): ServiceChild => {
        const exits: (() => void)[] = [];
        const child = {
          pid: (nextPid += 1),
          signals: [] as string[],
          exit: () => {
            for (const listener of exits) listener();
          },
        };
        children.push(child);
        return {
          pid: child.pid,
          onExit: (listener) => exits.push(listener),
          kill: (signal) => child.signals.push(signal),
        };
      },
      probe: () => Promise.resolve(answer),
      record: () => (record ? { ...record, startedAt: '2026-11-25T12:00:00.000Z' } : null),
      isAlive: (pid) => alive.has(pid),
      wait: () => Promise.resolve(),
      onChange: (state) => states.push(state),
    },
  };
  return result;
}

describe('the service started by the app', () => {
  it('is running only once it answers as the panel and wrote that it is the process just started', async () => {
    const machine = bench();
    const control = createServiceControl({
      ...machine.options,
      wait: () => {
        if (machine.children.length > 0) {
          machine.answer('service');
          machine.record(machine.children[0]?.pid ?? 0);
        }
        return Promise.resolve();
      },
    });
    expect(await control.start()).toBe('running');
    expect(machine.states).toEqual(['starting', 'running']);
    expect(machine.children).toHaveLength(1);
  });

  it('another process answering in its place is not trusted with the token', async () => {
    const machine = bench();
    let polls = 0;
    const control = createServiceControl({
      ...machine.options,
      wait: () => {
        polls += 1;
        machine.answer('service');
        machine.record(999);
        return Promise.resolve();
      },
    });
    expect(await control.start()).toBe('failed');
    expect(polls).toBeGreaterThan(100);
    expect(machine.children[0]?.signals).toEqual(['SIGTERM']);
  });

  it('a service that dies while starting is a failure', async () => {
    const machine = bench();
    const control = createServiceControl({
      ...machine.options,
      wait: () => {
        machine.children[0]?.exit();
        return Promise.resolve();
      },
    });
    expect(await control.start()).toBe('failed');
  });

  it('a port taken by another program starts nothing', async () => {
    const machine = bench();
    machine.answer('other');
    const control = createServiceControl(machine.options);
    expect(await control.start()).toBe('port_taken');
    expect(machine.children).toEqual([]);
  });

  it('a service already running from the command line is used, not started again', async () => {
    const machine = bench();
    machine.answer('service');
    machine.record(42);
    machine.alive.add(42);
    const control = createServiceControl(machine.options);
    expect(await control.start()).toBe('adopted');
    expect(machine.children).toEqual([]);
  });

  it('a note left by a service that died does not count as one running', async () => {
    const machine = bench();
    machine.answer('silent');
    machine.record(42);
    const control = createServiceControl({
      ...machine.options,
      wait: () => {
        machine.answer('service');
        machine.record(machine.children[0]?.pid ?? 0);
        return Promise.resolve();
      },
    });
    expect(await control.start()).toBe('running');
  });

  it('two starts at once start one service', async () => {
    const machine = bench();
    const control = createServiceControl({
      ...machine.options,
      wait: () => {
        machine.answer('service');
        machine.record(machine.children[0]?.pid ?? 0);
        return Promise.resolve();
      },
    });
    await Promise.all([control.start(), control.start()]);
    expect(machine.children).toHaveLength(1);
  });
});

describe('stopping the service', () => {
  async function running(machine: Bench) {
    const control = createServiceControl({
      ...machine.options,
      wait: () => {
        machine.answer('service');
        machine.record(machine.children[0]?.pid ?? 0);
        return Promise.resolve();
      },
    });
    await control.start();
    return control;
  }

  it('asks it to end, and it ends', async () => {
    const machine = bench();
    const control = await running(machine);
    const child = machine.children[0];
    const stopping = control.stop();
    child?.exit();
    await stopping;
    expect(child?.signals).toEqual(['SIGTERM']);
    expect(control.state()).toBe('stopped');
  });

  it('one that does not end in time is ended by force', async () => {
    const machine = bench();
    const control = await running(machine);
    await control.stop();
    expect(machine.children[0]?.signals).toEqual(['SIGTERM', 'SIGKILL']);
  });

  it('a service the app did not start is never stopped from here', async () => {
    const machine = bench();
    machine.answer('service');
    machine.record(42);
    machine.alive.add(42);
    const control = createServiceControl(machine.options);
    await control.start();
    await control.stop();
    expect(control.state()).toBe('adopted');
  });

  it('a service that ends by itself is told as stopped', async () => {
    const machine = bench();
    const control = await running(machine);
    machine.children[0]?.exit();
    expect(control.state()).toBe('stopped');
  });
});
