import { sep } from 'node:path';

export interface RecordedFront {
  folders: string[];
  sessionId: string | null;
}

export interface WindowRecord {
  windowId: string;
  pid: number;
  folders: string[];
  focused: boolean;
  focusedAt: string | null;
  seenAt: string;
  terminalPids: number[];
  front?: RecordedFront | null;
}

const WINDOW_RECORD_LIFETIME_MS = 1000 * 90; // 90 s

export function isCurrent(record: WindowRecord, now: Date): boolean {
  return now.getTime() - Date.parse(record.seenAt) < WINDOW_RECORD_LIFETIME_MS;
}

function depthOfFolderHolding(record: WindowRecord, directory: string): number {
  return record.folders
    .filter((folder) => directory === folder || directory.startsWith(`${folder}${sep}`))
    .reduce((deepest, folder) => Math.max(deepest, folder.length), -1);
}

function byFocus(a: WindowRecord, b: WindowRecord): number {
  return (
    Number(b.focused) - Number(a.focused) ||
    (b.focusedAt ?? '').localeCompare(a.focusedAt ?? '') ||
    a.windowId.localeCompare(b.windowId)
  );
}

export function windowHoldingTheFront(records: readonly WindowRecord[]): string | null {
  const first = [...records].sort(byFocus)[0];
  if (first === undefined || (!first.focused && first.focusedAt === null)) return null;
  return first.windowId;
}

export function frontAfterLeaving(
  records: readonly WindowRecord[],
  leaving: string,
): RecordedFront | null {
  if (windowHoldingTheFront(records) !== leaving) return null;
  const next = [...records].filter((record) => record.windowId !== leaving).sort(byFocus)[0];
  if (next === undefined) return null;
  return next.front ?? { folders: next.folders, sessionId: null };
}

export function windowToAlert(records: readonly WindowRecord[], directory: string): string | null {
  const depths = records.map((record) => ({
    record,
    depth: depthOfFolderHolding(record, directory),
  }));
  const deepest = Math.max(-1, ...depths.map((candidate) => candidate.depth));
  const pool = depths
    .filter((candidate) => candidate.depth === deepest)
    .map((candidate) => candidate.record)
    .sort(byFocus);
  return pool[0]?.windowId ?? null;
}

export function ownerOfProcesses(
  records: readonly WindowRecord[],
  processChain: readonly number[],
): string | null {
  for (const pid of processChain) {
    const owner = records.find((record) => record.terminalPids.includes(pid));
    if (owner) return owner.windowId;
  }
  return null;
}
