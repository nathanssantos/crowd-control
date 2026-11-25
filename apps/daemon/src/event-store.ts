import {
  type DomainEvent,
  type EventEnvelope,
  type EventType,
  parseEnvelope,
  sessionStream,
  TERMINALS_STREAM,
  WORKSPACE_STREAM,
} from '@crowd-control/protocol';
import type { Database } from 'better-sqlite3';

export type EventListener = (event: EventEnvelope) => void;

export interface EventStore {
  append(event: DomainEvent): EventEnvelope;
  readAfter(eventId: number): EventEnvelope[];
  readStream(stream: string, afterEventId: number): EventEnvelope[];
  readTypesSince(types: EventType[], since: string): EventEnvelope[];
  lastEventId(): number;
  subscribe(listener: EventListener): () => void;
}

interface EventRow {
  id: number;
  at: string;
  stream: string;
  type: string;
  payload: string;
}

function streamOf(event: DomainEvent): string {
  if (event.type === 'attention.raised') return sessionStream(event.payload.item.sessionId);
  if (event.type === 'request.created') return sessionStream(event.payload.request.sessionId);
  if ('terminalId' in event.payload) return TERMINALS_STREAM;
  return 'sessionId' in event.payload ? sessionStream(event.payload.sessionId) : WORKSPACE_STREAM;
}

export function createEventStore(database: Database, now: () => Date): EventStore {
  database.exec(`
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at TEXT NOT NULL,
      stream TEXT NOT NULL,
      type TEXT NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS events_by_stream ON events (stream, id);
  `);
  const insert = database.prepare<[string, string, string, string]>(
    'INSERT INTO events (at, stream, type, payload) VALUES (?, ?, ?, ?)',
  );
  const selectAfter = database.prepare<[number], EventRow>(
    'SELECT id, at, stream, type, payload FROM events WHERE id > ? ORDER BY id',
  );
  const selectStream = database.prepare<[string, number], EventRow>(
    'SELECT id, at, stream, type, payload FROM events WHERE stream = ? AND id > ? ORDER BY id',
  );
  const selectTypesSince = database.prepare<[string, string], EventRow>(
    'SELECT id, at, stream, type, payload FROM events WHERE at >= ? AND type IN (SELECT value FROM json_each(?)) ORDER BY id',
  );
  const selectLast = database.prepare<[], { id: number | null }>(
    'SELECT MAX(id) AS id FROM events',
  );
  const listeners = new Set<EventListener>();

  function toEnvelopes(rows: EventRow[]): EventEnvelope[] {
    return rows.flatMap((row) => {
      try {
        return [parseEnvelope({ ...row, payload: JSON.parse(row.payload) as unknown })];
      } catch {
        return [];
      }
    });
  }

  return {
    append(event) {
      const at = now().toISOString();
      const stream = streamOf(event);
      const { lastInsertRowid } = insert.run(at, stream, event.type, JSON.stringify(event.payload));
      const envelope = { ...event, id: Number(lastInsertRowid), at, stream };
      for (const listener of listeners) listener(envelope);
      return envelope;
    },
    readAfter(eventId) {
      return toEnvelopes(selectAfter.all(eventId));
    },
    readStream(stream, afterEventId) {
      return toEnvelopes(selectStream.all(stream, afterEventId));
    },
    readTypesSince(types, since) {
      return toEnvelopes(selectTypesSince.all(since, JSON.stringify(types)));
    },
    lastEventId() {
      return selectLast.get()?.id ?? 0;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
