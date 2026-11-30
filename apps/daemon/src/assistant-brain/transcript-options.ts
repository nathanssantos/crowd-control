import { closeSync, existsSync, openSync, readSync, statSync } from 'node:fs';
import { EFFORT_LEVELS, type EffortLevel } from '@crowd-control/protocol';
import { mainThreadModel, type TerminalSeen } from './terminal-brain.ts';

const OPTIONS_WATCH_MS = 1000;
const TAIL_BYTES = 256 * 1024; // 256 KB
const COMMAND_OUTPUT = /^<local-command-stdout>([\s\S]*)<\/local-command-stdout>$/u;
const MODEL_OUTPUT = /^(?:Set model to|Kept model as) `([^`]+)`(?:.* with `([^`]+)` effort)?/u;
const EFFORT_OUTPUT = /^Set effort level to (\w+)/u;
const LOCAL_COMMAND = 'local_command';

interface CommandEntry {
  type?: unknown;
  subtype?: unknown;
  isSidechain?: unknown;
  content?: unknown;
  message?: { content?: unknown };
}

function isEffort(value: string | undefined): value is EffortLevel {
  return value !== undefined && (EFFORT_LEVELS as readonly string[]).includes(value);
}

function contentOf(entry: CommandEntry): unknown {
  if (entry.type === 'system' && entry.subtype === LOCAL_COMMAND) return entry.content;
  return entry.type === 'user' ? entry.message?.content : undefined;
}

function commandOutputOf(line: string): string | null {
  let entry: CommandEntry;
  try {
    entry = JSON.parse(line) as CommandEntry;
  } catch {
    return null;
  }
  if (entry.isSidechain === true) return null;
  const content = contentOf(entry);
  if (typeof content !== 'string') return null;
  return COMMAND_OUTPUT.exec(content)?.[1] ?? null;
}

export function optionsSeenIn(line: string): TerminalSeen | null {
  const model = mainThreadModel(line);
  if (model !== null) return { model };
  const output = commandOutputOf(line);
  if (output === null) return null;
  const [, chosenModel, effortWithModel] = MODEL_OUTPUT.exec(output) ?? [];
  if (chosenModel !== undefined) {
    return {
      model: chosenModel,
      ...(isEffort(effortWithModel) ? { effort: effortWithModel } : {}),
    };
  }
  const effort = EFFORT_OUTPUT.exec(output)?.[1];
  return isEffort(effort) ? { effort } : null;
}

export interface TranscriptOptionsWatch {
  path: () => string | null;
  seen: (seen: TerminalSeen) => void;
  every?: (delayMs: number, task: () => void) => () => void;
}

interface WatchState {
  path: string | null;
  offset: number | null;
  partial: string;
}

const repeat = (delayMs: number, task: () => void) => {
  const handle = setInterval(task, delayMs);
  handle.unref();
  return () => {
    clearInterval(handle);
  };
};

function appendedText(path: string, { from, to }: { from: number; to: number }): string {
  const descriptor = openSync(path, 'r');
  try {
    const buffer = Buffer.alloc(to - from);
    const read = readSync(descriptor, buffer, 0, buffer.length, from);
    return buffer.subarray(0, read).toString('utf8');
  } finally {
    closeSync(descriptor);
  }
}

function newLines(state: WatchState, path: string): string[] {
  const size = statSync(path).size;
  const startsInTheTail = state.offset === null;
  const from = state.offset ?? Math.max(0, size - TAIL_BYTES);
  state.offset = size;
  if (size <= from) return [];
  const lines = (state.partial + appendedText(path, { from, to: size })).split('\n');
  state.partial = lines.pop() ?? '';
  return startsInTheTail && from > 0 ? lines.slice(1) : lines;
}

export function watchTranscriptOptions(watch: TranscriptOptionsWatch): () => void {
  const state: WatchState = { path: null, offset: null, partial: '' };
  const check = () => {
    const path = watch.path();
    if (path !== state.path) {
      state.path = path;
      state.offset = null;
      state.partial = '';
    }
    if (path === null || !existsSync(path)) return;
    const found = newLines(state, path).reduce<TerminalSeen>(
      (latest, line) => ({ ...latest, ...optionsSeenIn(line) }),
      {},
    );
    if (found.model !== undefined || found.effort !== undefined) watch.seen(found);
  };
  check();
  return (watch.every ?? repeat)(OPTIONS_WATCH_MS, check);
}
