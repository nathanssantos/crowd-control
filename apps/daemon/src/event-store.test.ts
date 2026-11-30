import type { DomainEvent } from '@crowd-control/protocol';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { createEventStore } from './event-store.ts';

const restored = (key: string): DomainEvent => ({ type: 'waiting.restored', payload: { key } });

function newStore() {
  const database = new Database(':memory:');
  return {
    database,
    store: createEventStore(database, () => new Date('2026-11-25T12:00:00.000Z')),
  };
}

function insertRow(database: Database.Database, type: string, payload: unknown): void {
  database
    .prepare('INSERT INTO events (at, stream, type, payload) VALUES (?, ?, ?, ?)')
    .run('2026-11-25T12:00:00.000Z', 'session:s1', type, JSON.stringify(payload));
}

describe('event store', () => {
  it('events get growing ids, and the workspace stream unless they are the terminal audit', () => {
    const { store } = newStore();
    const first = store.append(restored('a'));
    const second = store.append({
      type: 'terminal.closed',
      payload: { terminalId: 't1', end: 'panel_closed', exitCode: null },
    });
    const third = store.append({ type: 'terminal.session_closed', payload: { terminalId: 't2' } });
    expect([first.id, second.id, third.id]).toEqual([1, 2, 3]);
    expect([first.stream, second.stream, third.stream]).toEqual([
      'workspace',
      'terminals',
      'workspace',
    ]);
    expect(store.lastEventId()).toBe(3);
  });

  it('reading after an id returns only what came later', () => {
    const { store } = newStore();
    store.append(restored('a'));
    store.append(restored('b'));
    expect(store.readAfter(1).map((event) => event.id)).toEqual([2]);
  });

  it('reading a stream leaves the others out', () => {
    const { store } = newStore();
    store.append(restored('a'));
    store.append({
      type: 'terminal.closed',
      payload: { terminalId: 't1', end: 'exited', exitCode: 0 },
    });
    expect(store.readStream('terminals', 0).map((event) => event.id)).toEqual([2]);
  });

  it('a listener receives each event as it is recorded, until it unsubscribes', () => {
    const { store } = newStore();
    const seen: number[] = [];
    const unsubscribe = store.subscribe((event) => seen.push(event.id));
    store.append(restored('a'));
    unsubscribe();
    store.append(restored('b'));
    expect(seen).toEqual([1]);
  });

  it('a row of a type this version no longer knows, or does not know yet, is skipped', () => {
    const { database, store } = newStore();
    insertRow(database, 'request.created', { request: { id: 'r1' } });
    insertRow(database, 'future.event', {});
    insertRow(database, 'assistant.window_assistant_changed', {
      from: { id: 'root', name: 'Mestre', folder: '/dev' },
      to: { id: 'p1', name: 'Oficina', folder: '/dev/oficina' },
      windowId: 'w1',
    });
    store.append(restored('a'));
    expect(store.readAfter(0).map((event) => [event.id, event.type])).toEqual([
      [4, 'waiting.restored'],
    ]);
  });
});
