import { execFile } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, sep } from 'node:path';
import type { SetupFile, SetupFileRefusal } from '@crowd-control/protocol';

const OWNER_ONLY = 0o600;
const GIT_TIMEOUT_MS = 1000 * 15; // 15 s
const NOT_IGNORED = 1;
const KEY_LINE = /^\s*(?:export\s+)?([A-Z_]\w*)\s*=/i;

export async function ignoredFile(projectPath: string, path: string): Promise<SetupFile> {
  return { path, refusal: await refusalOf(realpathSync(projectPath), path) };
}

async function refusalOf(root: string, path: string): Promise<SetupFileRefusal | null> {
  const place = realPathOf(path);
  if (!place.startsWith(root + sep)) return 'outside_project';
  for (const name of new Set([path, place])) {
    const ignored = await gitExitCode(root, ['check-ignore', '--quiet', '--', name]);
    if (ignored === NOT_IGNORED) return 'not_ignored';
    if (ignored !== 0) return 'not_a_repository';
  }
  return null;
}

function realPathOf(path: string): string {
  if (existsSync(path)) return realpathSync(path);
  const parent = dirname(path);
  return parent === path ? path : join(realPathOf(parent), basename(path));
}

function gitExitCode(directory: string, argumentsList: string[]): Promise<number> {
  return new Promise((resolve) => {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- the person's own git, from their PATH
    execFile('git', ['-C', directory, ...argumentsList], { timeout: GIT_TIMEOUT_MS }, (error) => {
      if (!error) resolve(0);
      else resolve(typeof error.code === 'number' ? error.code : -1);
    });
  });
}

export function writeOwnerOnlyFile(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  if (existsSync(path)) chmodSync(path, OWNER_ONLY);
  writeFileSync(path, content, { mode: OWNER_ONLY });
  chmodSync(path, OWNER_ONLY);
}

export function writeTextFile(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

export function textOf(path: string): string {
  return existsSync(path) ? readFileSync(path, 'utf8') : '';
}

export function withKey(content: string, { name, value }: { name: string; value: string }): string {
  const lines = content.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const holdsKey = (line: string) => KEY_LINE.exec(line)?.[1] === name;
  const at = lines.findIndex(holdsKey);
  const written = `${name}=${value}`;
  const kept = lines.flatMap((line, index) => {
    if (index === at) return [written];
    return holdsKey(line) ? [] : [line];
  });
  return `${(at === -1 ? [...kept, written] : kept).join('\n')}\n`;
}
