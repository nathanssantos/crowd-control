import type { AssistantStatus } from '@crowd-control/protocol';
import { manualClock } from '@crowd-control/assistant-runtime/testing';
import { describe, expect, it } from 'vitest';
import { createScriptedPendingRequests } from './scripted-pending-requests.ts';

function bench(delayMs = 3000) {
  const clock = manualClock();
  const shown: AssistantStatus['pendingRequest'][] = [];
  const sent: string[] = [];
  const dropped: string[] = [];
  let ids = 0;
  const pending = createScriptedPendingRequests({
    clock,
    newId: () => `pending-${String((ids += 1))}`,
    delayMs: () => delayMs,
    show: (each) => shown.push(each),
    send: (text) => sent.push(text),
    drop: (text) => dropped.push(text),
  });
  return { clock, shown, sent, dropped, pending };
}

describe('a request that waits before it goes to the project', () => {
  it('shows with the time it goes, and goes by itself when the wait ends', () => {
    const { clock, shown, sent, pending } = bench();
    pending.hold('roda os testes');
    expect(shown.at(-1)).toMatchObject({
      text: 'roda os testes',
      sendsAt: new Date(clock.now().getTime() + 3000).toISOString(),
    });
    clock.advance(2999);
    expect(sent).toEqual([]);
    clock.advance(1);
    expect(sent).toEqual(['roda os testes']);
    expect(shown.at(-1)).toBeNull();
  });

  it('a correction keeps the same request, replaces the text and starts the wait again', () => {
    const { clock, sent, shown, pending } = bench();
    pending.hold('roda os testes');
    const first = shown.at(-1)?.id;
    clock.advance(2000);
    pending.hold('roda os testes do checkout');
    expect(shown.at(-1)?.id).toBe(first);
    clock.advance(2000);
    expect(sent).toEqual([]);
    clock.advance(1000);
    expect(sent).toEqual(['roda os testes do checkout']);
  });

  it('send goes now, cancel drops it and leaves it as not sent, and with nothing waiting both say so', () => {
    const { clock, sent, dropped, pending } = bench();
    pending.hold('roda os testes');
    expect(pending.act('send')).toBe('done');
    expect(sent).toEqual(['roda os testes']);
    pending.hold('apaga a branch');
    expect(pending.act('cancel')).toBe('done');
    expect(dropped).toEqual(['apaga a branch']);
    clock.advance(5000);
    expect(sent).toEqual(['roda os testes']);
    expect(pending.act('cancel')).toBe('none');
  });

  it('with no wait set, it goes straight', () => {
    const { shown, sent, pending } = bench(0);
    pending.hold('roda os testes');
    expect(sent).toEqual(['roda os testes']);
    expect(shown.filter((each) => each !== null)).toEqual([]);
  });
});
