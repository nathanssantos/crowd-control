import type { DomainEvent, EventEnvelope } from '@crowd-control/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotFound, Refused } from './errors.ts';
import { createTerminals, MAX_TERMINALS_TO_FETCH, TICKET_LIFE_MS } from './terminals.ts';

const PURPOSE = { kind: 'account_login', accountId: 'a1' } as const;
const COMMAND = "CLAUDE_CONFIG_DIR='/accounts/a1' claude";

function bench() {
  const events: EventEnvelope[] = [];
  const record = (event: DomainEvent) => {
    events.push({
      ...event,
      id: events.length + 1,
      at: new Date(Date.UTC(2026, 10, 25, 12, 0, events.length)).toISOString(),
      stream: 'terminals',
    });
  };
  let nextId = 0;
  const terminals = createTerminals({
    commandFor: () => Promise.resolve({ command: COMMAND, directory: '/data/terminal' }),
    newId: () => `t${String(++nextId)}`,
    record,
    recorded: () => events,
  });
  return { terminals, events };
}

describe('opening a terminal', () => {
  it('the command is born in the service, and the opening is audited at once', async () => {
    const { terminals, events } = bench();
    expect(await terminals.open(PURPOSE)).toEqual({
      terminalId: 't1',
      command: COMMAND,
      directory: '/data/terminal',
    });
    expect(events.map((event) => [event.type, event.payload])).toEqual([
      [
        'terminal.opened',
        { terminalId: 't1', command: COMMAND, directory: '/data/terminal', purpose: PURPOSE },
      ],
    ]);
    expect(terminals.openings()).toMatchObject([{ terminalId: 't1', purpose: PURPOSE, end: null }]);
  });

  it('the program that runs it fetches the command by its id, once', async () => {
    const { terminals } = bench();
    const opened = await terminals.open(PURPOSE);
    expect(terminals.fetch(opened.terminalId)).toEqual(opened);
    expect(terminals.fetch(opened.terminalId)).toBeNull();
    expect(terminals.fetch('nobody-opened-this')).toBeNull();
  });

  it('no more than the limit wait to be fetched at once', async () => {
    const { terminals } = bench();
    for (let index = 0; index < MAX_TERMINALS_TO_FETCH; index += 1) await terminals.open(PURPOSE);
    await expect(terminals.open(PURPOSE)).rejects.toBeInstanceOf(Refused);
    terminals.fetch('t1');
    await expect(terminals.open(PURPOSE)).resolves.toMatchObject({ terminalId: 't5' });
  });
});

describe('how a terminal ended', () => {
  it('a command that exited is audited with its code, once', async () => {
    const { terminals } = bench();
    const { terminalId } = await terminals.open(PURPOSE);
    terminals.fetch(terminalId);
    terminals.close(terminalId, { end: 'exited', exitCode: 0 });
    expect(terminals.openings()).toMatchObject([{ terminalId, end: 'exited', exitCode: 0 }]);
    expect(() => {
      terminals.close(terminalId, { end: 'panel_closed' });
    }).toThrow(Refused);
  });

  it('a terminal the person closed before the end has no code', async () => {
    const { terminals } = bench();
    const { terminalId } = await terminals.open(PURPOSE);
    terminals.fetch(terminalId);
    terminals.close(terminalId, { end: 'panel_closed' });
    expect(terminals.openings()).toMatchObject([{ end: 'panel_closed', exitCode: null }]);
  });

  it('a terminal nobody opened has no ending to record', () => {
    const { terminals } = bench();
    expect(() => {
      terminals.close('t9', { end: 'exited', exitCode: 1 });
    }).toThrow(NotFound);
  });

  it('a terminal opened before the service restarted can still say how it ended', async () => {
    const { terminals, events } = bench();
    const { terminalId } = await terminals.open(PURPOSE);
    terminals.fetch(terminalId);
    const afterRestart = createTerminals({
      commandFor: () => Promise.reject(new Error('not used')),
      newId: () => 'unused',
      record: (event) => {
        events.push({
          ...event,
          id: events.length + 1,
          at: '2026-11-25T13:00:00.000Z',
          stream: 'terminals',
        });
      },
      recorded: () => events,
    });
    afterRestart.close(terminalId, { end: 'exited', exitCode: 2 });
    expect(afterRestart.openings()).toMatchObject([{ terminalId, end: 'exited', exitCode: 2 }]);
  });

  it('stopping the service ends what was never fetched, and leaves alone what runs elsewhere', async () => {
    const { terminals } = bench();
    const fetched = await terminals.open(PURPOSE);
    terminals.fetch(fetched.terminalId);
    const waiting = await terminals.open(PURPOSE);
    terminals.closeAll();
    expect(terminals.openings().map((opening) => [opening.terminalId, opening.end])).toEqual([
      [waiting.terminalId, 'never_fetched'],
      [fetched.terminalId, null],
    ]);
  });
});

describe('a command nobody fetched', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('expires, and the audit says it was never fetched', async () => {
    const { terminals } = bench();
    const { terminalId } = await terminals.open(PURPOSE);
    vi.advanceTimersByTime(TICKET_LIFE_MS);
    expect(terminals.fetch(terminalId)).toBeNull();
    expect(terminals.openings()).toMatchObject([{ terminalId, end: 'never_fetched' }]);
  });

  it('a command fetched in time does not expire', async () => {
    const { terminals } = bench();
    const { terminalId } = await terminals.open(PURPOSE);
    terminals.fetch(terminalId);
    vi.advanceTimersByTime(TICKET_LIFE_MS);
    expect(terminals.openings()).toMatchObject([{ terminalId, end: null }]);
  });
});
