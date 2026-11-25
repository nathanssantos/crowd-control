import type { DomainEvent } from '@crowd-control/protocol';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { createEventStore } from './event-store.ts';

const stateChanged = (sessionId: string): DomainEvent => ({
  type: 'session.state_changed',
  payload: { sessionId, state: 'working' },
});

function newStore() {
  const database = new Database(':memory:');
  return {
    database,
    store: createEventStore(database, () => new Date('2026-11-25T12:00:00.000Z')),
  };
}

describe('event store', () => {
  it('events get growing ids and the stream of their session', () => {
    const { store } = newStore();
    const first = store.append(stateChanged('s1'));
    const second = store.append(stateChanged('s2'));
    expect([first.id, second.id]).toEqual([1, 2]);
    expect([first.stream, second.stream]).toEqual(['session:s1', 'session:s2']);
    expect(store.lastEventId()).toBe(2);
  });

  it('an event without session belongs to the workspace stream', () => {
    const { store } = newStore();
    const event = store.append({ type: 'project.removed', payload: { projectId: 'p1' } });
    expect(event.stream).toBe('workspace');
  });

  it('reading after an id returns only what came later', () => {
    const { store } = newStore();
    store.append(stateChanged('s1'));
    store.append(stateChanged('s1'));
    expect(store.readAfter(1).map((event) => event.id)).toEqual([2]);
  });

  it('reading a stream leaves the other sessions out', () => {
    const { store } = newStore();
    store.append(stateChanged('s1'));
    store.append(stateChanged('s2'));
    expect(store.readStream('session:s2', 0).map((event) => event.id)).toEqual([2]);
  });

  it('a listener receives each event as it is recorded, until it unsubscribes', () => {
    const { store } = newStore();
    const seen: number[] = [];
    const unsubscribe = store.subscribe((event) => seen.push(event.id));
    store.append(stateChanged('s1'));
    unsubscribe();
    store.append(stateChanged('s1'));
    expect(seen).toEqual([1]);
  });

  it('a row written by a newer version is skipped instead of breaking the read', () => {
    const { database, store } = newStore();
    database
      .prepare('INSERT INTO events (at, stream, type, payload) VALUES (?, ?, ?, ?)')
      .run('2026-11-25T12:00:00.000Z', 'workspace', 'future.event', '{}');
    store.append(stateChanged('s1'));
    expect(store.readAfter(0).map((event) => event.type)).toEqual(['session.state_changed']);
  });

  it('reading by type since a moment returns only those types from that moment on', () => {
    const { database, store } = newStore();
    database
      .prepare('INSERT INTO events (at, stream, type, payload) VALUES (?, ?, ?, ?)')
      .run('2026-11-20T12:00:00.000Z', 'workspace', 'project.removed', '{"projectId":"old"}');
    store.append({ type: 'project.removed', payload: { projectId: 'p1' } });
    store.append(stateChanged('s1'));
    const read = store.readTypesSince(['project.removed'], '2026-11-24T00:00:00.000Z');
    expect(read.map((event) => event.payload)).toEqual([{ projectId: 'p1' }]);
  });
});
