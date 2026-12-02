import { createHash } from 'node:crypto';
import {
  closeSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { isCurrent, type WindowRecord, windowToAlert } from './election.ts';

export const WINDOWS_FOLDER = 'extension-windows';
export const CLAIMS_FOLDER = 'extension-alerts';
const OWNER_ONLY_DIRECTORY = 0o700;
const OWNER_ONLY_FILE = 0o600;
const CLAIM_LIFETIME_MS = 1000 * 60 * 60 * 24; // 24 h
const RECORD_SUFFIX = '.json';

const windowRecordSchema = z.object({
  windowId: z.string().min(1),
  pid: z.number().int().positive(),
  folders: z.array(z.string()),
  focused: z.boolean(),
  focusedAt: z.string().nullable(),
  seenAt: z.string(),
  terminalPids: z.array(z.number().int()).default([]),
  front: z
    .object({ folders: z.array(z.string()), sessionId: z.string().nullable() })
    .nullable()
    .default(null),
});

export interface RegistryDependencies {
  isAlive: (pid: number) => boolean;
  now: () => Date;
}

function folderOf(dataFolder: string, name: string): string {
  const folder = join(dataFolder, name);
  mkdirSync(folder, { recursive: true, mode: OWNER_ONLY_DIRECTORY });
  return folder;
}

export function writeWindowRecord(dataFolder: string, record: WindowRecord): void {
  const folder = folderOf(dataFolder, WINDOWS_FOLDER);
  const target = join(folder, `${record.windowId}${RECORD_SUFFIX}`);
  const draft = `${target}.${String(process.pid)}.draft`;
  writeFileSync(draft, JSON.stringify(record), { mode: OWNER_ONLY_FILE });
  renameSync(draft, target);
}

export function removeWindowRecord(dataFolder: string, windowId: string): void {
  rmSync(join(dataFolder, WINDOWS_FOLDER, `${windowId}${RECORD_SUFFIX}`), { force: true });
}

export function currentWindows(
  dataFolder: string,
  dependencies: RegistryDependencies,
): WindowRecord[] {
  const folder = folderOf(dataFolder, WINDOWS_FOLDER);
  return readdirSync(folder)
    .filter((name) => name.endsWith(RECORD_SUFFIX))
    .flatMap((name) => {
      const parsed = windowRecordSchema.safeParse(parseOrNull(join(folder, name)));
      return parsed.success ? [parsed.data] : [];
    })
    .filter((record) => isCurrent(record, dependencies.now()) && dependencies.isAlive(record.pid));
}

function parseOrNull(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

export function claimAlert(options: { dataFolder: string; key: string; now: Date }): boolean {
  const { dataFolder, key, now } = options;
  const folder = folderOf(dataFolder, CLAIMS_FOLDER);
  forgetOldClaims(folder, now);
  const name = createHash('sha256').update(key).digest('hex').slice(0, 32);
  try {
    closeSync(openSync(join(folder, name), 'wx', OWNER_ONLY_FILE));
    return true;
  } catch {
    return false;
  }
}

function forgetOldClaims(folder: string, now: Date): void {
  for (const name of readdirSync(folder)) {
    const path = join(folder, name);
    if (now.getTime() - statSync(path).mtimeMs > CLAIM_LIFETIME_MS) rmSync(path, { force: true });
  }
}

export type AlertDecision = 'show' | 'another_window' | 'already_shown';

export function decideAlert(options: {
  dataFolder: string;
  windowId: string;
  directory: string;
  key: string;
  dependencies: RegistryDependencies;
}): AlertDecision {
  const { dataFolder, windowId, directory, key, dependencies } = options;
  const chosen = windowToAlert(currentWindows(dataFolder, dependencies), directory);
  if (chosen !== windowId) return 'another_window';
  return claimAlert({ dataFolder, key, now: dependencies.now() }) ? 'show' : 'already_shown';
}
