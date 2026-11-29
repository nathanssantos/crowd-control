import { closeSync, existsSync, openSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { TerminalSession } from '@crowd-control/protocol';
import { transcriptsFolderOf } from './project-history.ts';

const TAIL_BYTES = 256 * 1024; // 256 KB
const TRANSCRIPT_SUFFIX = '.jsonl';
const STILL_WORKING = 'tool_use';
const TURN_ENTRIES: ReadonlySet<unknown> = new Set(['user', 'assistant']);
const DELIVERED_TEXT = 'queued_command';

interface TailEntry {
  type?: unknown;
  isSidechain?: unknown;
  message?: { stop_reason?: unknown };
  attachment?: { type?: unknown };
}

function movesTheTurn(entry: TailEntry): boolean {
  if (entry.isSidechain === true) return false;
  return TURN_ENTRIES.has(entry.type) || entry.attachment?.type === DELIVERED_TEXT;
}

export function transcriptPathOf(
  session: Pick<TerminalSession, 'id' | 'directory' | 'configDirectory'>,
  primaryConfigDirectory: string,
): string {
  const folder = transcriptsFolderOf(
    session.configDirectory ?? primaryConfigDirectory,
    session.directory,
  );
  return join(folder, `${session.id}${TRANSCRIPT_SUFFIX}`);
}

function tailOf(path: string): string {
  const size = statSync(path).size;
  const length = Math.min(TAIL_BYTES, size);
  const descriptor = openSync(path, 'r');
  try {
    const buffer = Buffer.alloc(length);
    const read = readSync(descriptor, buffer, 0, length, size - length);
    return buffer.subarray(0, read).toString('utf8');
  } finally {
    closeSync(descriptor);
  }
}

function lastTurnEntry(tail: string): TailEntry | null {
  const lines = tail.split('\n').reverse();
  for (const line of lines) {
    let entry: TailEntry;
    try {
      entry = JSON.parse(line) as TailEntry;
    } catch {
      continue;
    }
    if (movesTheTurn(entry)) return entry;
  }
  return null;
}

export function transcriptShowsTurnEnded(path: string): boolean {
  if (!existsSync(path)) return false;
  const last = lastTurnEntry(tailOf(path));
  if (last?.type !== 'assistant') return false;
  const reason = last.message?.stop_reason;
  return typeof reason === 'string' && reason !== STILL_WORKING;
}
