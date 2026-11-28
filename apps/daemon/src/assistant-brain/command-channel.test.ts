import type { DomainEvent } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { createEventCommandChannel } from './command-channel.ts';

function channel() {
  const events: DomainEvent[] = [];
  const deadlines: (() => void)[] = [];
  let cancelled = 0;
  const commands = createEventCommandChannel({
    record: (event) => events.push(event),
    newId: () => 'command-1',
    now: () => new Date('2026-11-28T12:00:00.000Z'),
    after: (_delay, task) => {
      deadlines.push(task);
      return () => {
        cancelled += 1;
      };
    },
  });
  return { commands, events, deadlines, cancelled: () => cancelled };
}

const TYPE = { kind: 'type_into_session', sessionId: 'shop-1', text: 'roda os testes' } as const;

describe('the command channel over the event stream', () => {
  it('a command is announced with its deadline, and the window that claims it runs it', async () => {
    const { commands, events, cancelled } = channel();
    const result = commands.run(TYPE);
    expect(events[0]).toEqual({
      type: 'assistant.command_requested',
      payload: {
        commandId: 'command-1',
        assistantId: 'root',
        command: TYPE,
        deadline: '2026-11-28T12:00:15.000Z',
      },
    });
    expect(commands.claim('command-1', 'window-a')).toBe(true);
    expect(commands.claim('command-1', 'window-b')).toBe(false);
    expect(commands.finish('command-1', { windowId: 'window-b', ok: true, message: null })).toBe(
      false,
    );
    expect(commands.finish('command-1', { windowId: 'window-a', ok: true, message: null })).toBe(
      true,
    );
    expect(await result).toEqual({ outcome: 'done', message: null });
    expect(events.map((event) => event.type)).toEqual([
      'assistant.command_requested',
      'assistant.command_claimed',
      'assistant.command_finished',
    ]);
    expect(cancelled()).toBe(1);
  });

  it('a window that could not run it reports the failure', async () => {
    const { commands } = channel();
    const result = commands.run(TYPE);
    commands.claim('command-1', 'window-a');
    commands.finish('command-1', { windowId: 'window-a', ok: false, message: 'Sessão ocupada.' });
    expect(await result).toEqual({ outcome: 'failed', message: 'Sessão ocupada.' });
  });

  it('with no window that owns the terminal, the command expires', async () => {
    const { commands, deadlines } = channel();
    const result = commands.run(TYPE);
    deadlines[0]!();
    expect((await result).outcome).toBe('expired');
    expect(commands.claim('command-1', 'window-a')).toBe(false);
    expect(commands.finish('command-1', { windowId: 'window-a', ok: true, message: null })).toBe(
      false,
    );
  });

  it('a command nobody asked for cannot be claimed', () => {
    expect(channel().commands.claim('command-9', 'window-a')).toBe(false);
  });
});
