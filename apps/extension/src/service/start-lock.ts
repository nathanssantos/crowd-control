import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

export const START_LOCK_FILE = 'service.lock';
export const START_LOCK_LIFETIME_MS = 1000 * 60; // 1 min
const OWNER_ONLY_DIRECTORY = 0o700;
const OWNER_ONLY_FILE = 0o600;

const lockSchema = z.object({ pid: z.number().int(), at: z.string() });

export interface StartLockDependencies {
  pid: number;
  now: () => Date;
  isAlive: (pid: number) => boolean;
}

function holderOf(path: string): z.infer<typeof lockSchema> | null {
  try {
    return lockSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    return null;
  }
}

function abandoned(path: string, dependencies: StartLockDependencies): boolean {
  const holder = holderOf(path);
  if (holder === null) return true;
  const age = dependencies.now().getTime() - Date.parse(holder.at);
  return age >= START_LOCK_LIFETIME_MS || !dependencies.isAlive(holder.pid);
}

function create(path: string, dependencies: StartLockDependencies): boolean {
  try {
    const handle = openSync(path, 'wx', OWNER_ONLY_FILE);
    writeSync(
      handle,
      JSON.stringify({ pid: dependencies.pid, at: dependencies.now().toISOString() }),
    );
    closeSync(handle);
    return true;
  } catch {
    return false;
  }
}

export function claimStart(folder: string, dependencies: StartLockDependencies): boolean {
  mkdirSync(folder, { recursive: true, mode: OWNER_ONLY_DIRECTORY });
  const path = join(folder, START_LOCK_FILE);
  if (create(path, dependencies)) return true;
  if (!abandoned(path, dependencies)) return false;
  rmSync(path, { force: true });
  return create(path, dependencies);
}

export function releaseStart(folder: string, pid: number): void {
  const path = join(folder, START_LOCK_FILE);
  if (holderOf(path)?.pid === pid) rmSync(path, { force: true });
}
