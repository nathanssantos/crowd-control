import {
  closeSync,
  existsSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import type { ProjectSession } from '@crowd-control/protocol';
import { claudeProjectSlug } from './claude-rules.ts';

const TRANSCRIPT_SUFFIX = '.jsonl';
const HEAD_BYTES = 64 * 1024; // 64 KB
const TITLE_LENGTH = 120;
const ENGINE_MESSAGE = '<';

interface TranscriptEntry {
  type?: unknown;
  summary?: unknown;
  customTitle?: unknown;
  isSidechain?: unknown;
  message?: { role?: unknown; content?: unknown };
}

function oneLine(text: string): string {
  const flat = text.replace(/\s+/gu, ' ').trim();
  return flat.length > TITLE_LENGTH ? `${flat.slice(0, TITLE_LENGTH - 1)}…` : flat;
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((block: unknown) => {
      const typed = block as { type?: unknown; text?: unknown };
      return typed.type === 'text' && typeof typed.text === 'string' ? typed.text : '';
    })
    .join(' ');
}

function promptOf(entry: TranscriptEntry): string | null {
  if (entry.type !== 'user' || entry.isSidechain === true) return null;
  const content = entry.message?.content;
  const trimmed = textOf(content).trim();
  return trimmed === '' || trimmed.startsWith(ENGINE_MESSAGE) ? null : trimmed;
}

export function titleOfTranscript(head: string): string | null {
  let named: string | null = null;
  let firstPrompt: string | null = null;
  for (const line of head.split('\n')) {
    let entry: TranscriptEntry;
    try {
      entry = JSON.parse(line) as TranscriptEntry;
    } catch {
      continue;
    }
    if (entry.type === 'custom-title' && typeof entry.customTitle === 'string') {
      named = entry.customTitle;
    } else if (entry.type === 'summary' && typeof entry.summary === 'string' && named === null) {
      named = entry.summary;
    } else {
      firstPrompt ??= promptOf(entry);
    }
  }
  const title = named ?? firstPrompt;
  return title === null ? null : oneLine(title);
}

function headOf(path: string): string {
  const descriptor = openSync(path, 'r');
  try {
    const buffer = Buffer.alloc(Math.min(HEAD_BYTES, statSync(path).size));
    const read = readSync(descriptor, buffer, 0, buffer.length, 0);
    return buffer.subarray(0, read).toString('utf8');
  } finally {
    closeSync(descriptor);
  }
}

export function transcriptsFolderOf(configDirectory: string, folder: string): string {
  const real = existsSync(folder) ? realpathSync(folder) : folder;
  return join(configDirectory, 'projects', claudeProjectSlug(real));
}

export function projectHistory(
  { configDirectory, folder }: { configDirectory: string; folder: string },
  limit: number,
): ProjectSession[] {
  const transcripts = transcriptsFolderOf(configDirectory, folder);
  if (!existsSync(transcripts)) return [];
  return readdirSync(transcripts)
    .filter((name) => name.endsWith(TRANSCRIPT_SUFFIX))
    .map((name) => {
      const path = join(transcripts, name);
      return { path, modified: statSync(path).mtime };
    })
    .sort((left, right) => right.modified.getTime() - left.modified.getTime())
    .slice(0, limit)
    .map(({ path, modified }) => ({
      sessionId: basename(path, TRANSCRIPT_SUFFIX),
      title: titleOfTranscript(headOf(path)),
      lastActivityAt: modified.toISOString(),
      place: 'history' as const,
    }));
}
