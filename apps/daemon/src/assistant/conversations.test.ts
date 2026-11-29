import type { EventEnvelope } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { conversationsOf } from './conversations.ts';

let nextId = 0;

function event(type: string, payload: object, at: string): EventEnvelope {
  nextId += 1;
  return { id: nextId, stream: 'assistant', type, payload, at } as EventEnvelope;
}

describe('the conversations of the assistant, per folder', () => {
  const events = [
    event('assistant.conversation_started', { sessionId: 'a' }, '2026-11-28T10:00:00.000Z'),
    event('assistant.conversation_started', { sessionId: 'b' }, '2026-11-28T11:00:00.000Z'),
    event(
      'assistant.conversation_chosen',
      { folder: '/shop', sessionId: 'a' },
      '2026-11-28T12:00:00.000Z',
    ),
    event(
      'assistant.conversation_chosen',
      { folder: '/blog', sessionId: null },
      '2026-11-28T13:00:00.000Z',
    ),
  ];

  it('lists the past conversations newest first, once each', () => {
    expect(conversationsOf(events, '/shop').conversations).toEqual([
      { sessionId: 'b', startedAt: '2026-11-28T11:00:00.000Z' },
      { sessionId: 'a', startedAt: '2026-11-28T10:00:00.000Z' },
    ]);
  });

  it('each folder keeps its own choice, and a folder that never chose has none', () => {
    expect(conversationsOf(events, '/shop').chosen).toEqual({ sessionId: 'a' });
    expect(conversationsOf(events, '/blog').chosen).toEqual({ sessionId: null });
    expect(conversationsOf(events, '/other').chosen).toBeNull();
  });

  it('the current conversation is the last one started or chosen', () => {
    expect(conversationsOf(events, '/shop').current).toBeNull();
    expect(conversationsOf(events.slice(0, 3), '/shop').current).toBe('a');
  });
});
