import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { DirectoryListing } from '@crowd-control/protocol';

export class NotADirectory extends Error {}

export function listDirectory(requestedPath: string | undefined, root: string): DirectoryListing {
  const path = resolve(requestedPath && requestedPath.length > 0 ? requestedPath : root);
  if (!isDirectory(path)) throw new NotADirectory(path);
  const parent = dirname(path);
  const entries = readdirSync(path, { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith('.'))
    .map((entry) => ({ name: entry.name, path: join(path, entry.name) }))
    .filter((entry) => isDirectory(entry.path))
    .map((entry) => ({ ...entry, hasClaudeConfig: hasClaudeConfig(entry.path) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { path, parent: parent === path ? null : parent, entries };
}

export function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function hasClaudeConfig(path: string): boolean {
  return existsSync(join(path, '.claude')) || existsSync(join(path, 'CLAUDE.md'));
}
