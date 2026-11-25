import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { z } from 'zod';

export interface SavedSnapshots<T> {
  latest: (projectPath: string) => T | null;
  keep: (projectPath: string, snapshot: T) => void;
}

export function createSavedSnapshots<T>(
  directory: string,
  schema: z.ZodType<T>,
): SavedSnapshots<T> {
  const known = new Map<string, T>();

  function fileOf(projectPath: string): string {
    const name = createHash('sha256').update(projectPath).digest('hex').slice(0, 24);
    return join(directory, `${name}.json`);
  }

  function fromDisk(projectPath: string): T | null {
    const file = fileOf(projectPath);
    if (!existsSync(file)) return null;
    try {
      const snapshot = schema.parse(JSON.parse(readFileSync(file, 'utf8')));
      known.set(projectPath, snapshot);
      return snapshot;
    } catch {
      return null;
    }
  }

  return {
    latest: (projectPath) => known.get(projectPath) ?? fromDisk(projectPath),
    keep(projectPath, snapshot) {
      known.set(projectPath, snapshot);
      mkdirSync(directory, { recursive: true });
      writeFileSync(fileOf(projectPath), JSON.stringify(snapshot));
    },
  };
}
