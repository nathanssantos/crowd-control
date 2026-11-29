import {
  ASSISTANT_STREAM,
  type DomainEvent,
  type EventEnvelope,
  type EventType,
  parseEnvelope,
  TERMINALS_STREAM,
  WORKSPACE_STREAM,
} from '@crowd-control/protocol';
import type { Database } from 'better-sqlite3';

export type EventListener = (event: EventEnvelope) => void;

export interface EventStore {
  append(event: DomainEvent): EventEnvelope;
  readAfter(eventId: number): EventEnvelope[];
  readStream(stream: string, afterEventId: number): EventEnvelope[];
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

const TERMINAL_AUDIT: ReadonlySet<EventType> = new Set(['terminal.opened', 'terminal.closed']);

function streamOf(event: DomainEvent): string {
  if (event.type.startsWith('assistant.')) return ASSISTANT_STREAM;
  return TERMINAL_AUDIT.has(event.type) ? TERMINALS_STREAM : WORKSPACE_STREAM;
}

function preparedStatements(database: Database) {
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
  return {
    insert: database.prepare<[string, string, string, string]>(
      'INSERT INTO events (at, stream, type, payload) VALUES (?, ?, ?, ?)',
    ),
    selectAfter: database.prepare<[number], EventRow>(
      'SELECT id, at, stream, type, payload FROM events WHERE id > ? ORDER BY id',
    ),
    selectStream: database.prepare<[string, number], EventRow>(
      'SELECT id, at, stream, type, payload FROM events WHERE stream = ? AND id > ? ORDER BY id',
    ),
    selectLast: database.prepare<[], { id: number | null }>('SELECT MAX(id) AS id FROM events'),
  };
}

function toEnvelopes(rows: EventRow[]): EventEnvelope[] {
  return rows.flatMap((row) => {
    try {
      return [parseEnvelope({ ...row, payload: JSON.parse(row.payload) as unknown })];
    } catch {
      return [];
    }
  });
}

export function createEventStore(database: Database, now: () => Date): EventStore {
  const { insert, selectAfter, selectStream, selectLast } = preparedStatements(database);
  const listeners = new Set<EventListener>();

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
