import type { DomainEvent, EventEnvelope } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { terminalOpeningsIn } from './terminals.ts';

function recorded(events: DomainEvent[]): EventEnvelope[] {
  return events.map((event, index) => ({
    ...event,
    id: index + 1,
    at: `2026-11-25T12:00:0${String(index)}.000Z`,
    stream: 'workspace',
  }));
}

function opened(terminalId: string): DomainEvent {
  return {
    type: 'terminal.opened',
    payload: {
      terminalId,
      purpose: { kind: 'account_login', accountId: 'a1' },
      command: 'claude',
      directory: '/home/dev',
    },
  };
}

describe('the audit of the terminal', () => {
  it('every opening stays, the latest first, with how it ended', () => {
    const openings = terminalOpeningsIn(
      recorded([
        opened('t1'),
        { type: 'terminal.closed', payload: { terminalId: 't1', end: 'exited', exitCode: 0 } },
        opened('t2'),
      ]),
    );
    expect(openings).toMatchObject([
      { terminalId: 't2', end: null, endedAt: null },
      {
        terminalId: 't1',
        end: 'exited',
        exitCode: 0,
        openedAt: '2026-11-25T12:00:00.000Z',
        endedAt: '2026-11-25T12:00:01.000Z',
      },
    ]);
  });

  it('an ending without its opening is nothing to show', () => {
    expect(
      terminalOpeningsIn(
        recorded([
          { type: 'terminal.closed', payload: { terminalId: 't9', end: 'exited', exitCode: 1 } },
        ]),
      ),
    ).toEqual([]);
  });
});
