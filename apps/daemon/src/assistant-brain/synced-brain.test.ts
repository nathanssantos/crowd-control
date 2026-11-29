import type { BrainEvent, BrainTurn } from '@crowd-control/assistant-runtime';
import { describe, expect, it } from 'vitest';
import { createSyncedBrain } from './synced-brain.ts';
import type { TerminalBrain } from './terminal-brain.ts';

const TURN: BrainTurn = {
  turnId: 'turn-1',
  text: 'oi',
  name: 'Vega',
  model: 'sonnet',
  persona: { prompt: '', honesty: 90, humor: 75 },
};

function part(name: string, calls: string[]) {
  let listener: ((event: BrainEvent) => void) | null = null;
  return {
    listen: (next: (event: BrainEvent) => void) => {
      listener = next;
      return () => {
        calls.push(`${name}:left`);
      };
    },
    send: () => calls.push(`${name}:send`),
    interrupt: (turnId: string) => calls.push(`${name}:interrupt:${turnId}`),
    serviceTurn: () => {
      calls.push(`${name}:notice`);
      return true;
    },
    busy: () => name === 'terminal',
    emit: (event: BrainEvent) => listener?.(event),
  };
}

function setup() {
  const calls: string[] = [];
  const terminal = part('terminal', calls);
  const service = {
    ...part('service', calls),
    release: () => calls.push('service:release'),
    resume: () => calls.push('service:resume'),
    released: () => true,
    lastPersona: () => ({ name: 'Vega', prompt: '' }),
    warm: () => {
      calls.push('service:warm');
      return Promise.resolve();
    },
  };
  let inTerminal = false;
  const brain = createSyncedBrain({
    service: service,
    terminal: terminal as unknown as TerminalBrain,
    inTerminal: () => inTerminal,
  });
  return { brain, calls, terminal, service, open: (value: boolean) => (inTerminal = value) };
}

describe('one conversation, led by the service or by the terminal', () => {
  it('turns, notices and busy go to whoever leads, and the rest stays with the service', async () => {
    const { brain, calls, open } = setup();
    brain.send(TURN);
    expect(brain.serviceTurn('aviso')).toBe(true);
    expect(brain.busy()).toBe(false);
    open(true);
    brain.send(TURN);
    expect(brain.serviceTurn('aviso')).toBe(true);
    expect(brain.busy()).toBe(true);
    brain.interrupt('turn-1');
    brain.release();
    brain.resume();
    expect(brain.released()).toBe(true);
    expect(brain.lastPersona()).toEqual({ name: 'Vega', prompt: '' });
    await brain.warm({ name: 'Vega', model: 'sonnet', persona: TURN.persona });
    expect(calls).toEqual([
      'service:send',
      'service:notice',
      'terminal:send',
      'terminal:notice',
      'terminal:interrupt:turn-1',
      'service:interrupt:turn-1',
      'service:release',
      'service:resume',
      'service:warm',
    ]);
  });

  it('the events of both reach the runtime, and leaving stops both', () => {
    const { brain, calls, terminal, service } = setup();
    const events: BrainEvent[] = [];
    const leave = brain.listen((event) => events.push(event));
    service.emit({ kind: 'piece', turnId: 'a', text: 'do serviço' });
    terminal.emit({ kind: 'piece', turnId: 'b', text: 'do terminal' });
    leave();
    expect(events.map((event) => event.turnId)).toEqual(['a', 'b']);
    expect(calls).toEqual(['service:left', 'terminal:left']);
  });
});

describe('a project conversation attached to the window', () => {
  it('takes the turns and the interrupt before anyone else, and its busy counts', () => {
    const calls: string[] = [];
    const service = {
      ...part('service', calls),
      release: () => undefined,
      resume: () => undefined,
      released: () => false,
      lastPersona: () => null,
      warm: () => Promise.resolve(),
    };
    const terminal = part('terminal', calls);
    const project = { ...part('project', calls), busy: () => true };
    let attached = true;
    const fanOut = new Set<(event: BrainEvent) => void>();
    const brain = createSyncedBrain({
      service,
      terminal: terminal as unknown as TerminalBrain,
      inTerminal: () => false,
      project: () => (attached ? (project as unknown as TerminalBrain) : null),
      projects: {
        listen: (listener) => {
          fanOut.add(listener);
          return () => fanOut.delete(listener);
        },
      },
    });
    const heard: BrainEvent[] = [];
    brain.listen((event) => heard.push(event));
    brain.send(TURN);
    brain.interrupt('turn-1');
    expect(brain.busy()).toBe(true);
    expect(brain.serviceTurn('aviso')).toBe(true);
    for (const listener of fanOut) listener({ kind: 'done', turnId: 'p-1', waitsForYou: false });
    attached = false;
    brain.send(TURN);
    expect(calls).toEqual([
      'project:send',
      'project:interrupt:turn-1',
      'terminal:interrupt:turn-1',
      'service:interrupt:turn-1',
      'service:notice',
      'service:send',
    ]);
    expect(heard).toEqual([{ kind: 'done', turnId: 'p-1', waitsForYou: false }]);
  });
});
