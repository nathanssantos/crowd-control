import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_ASSISTANT_SETTINGS } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';

const REPOSITORY = fileURLToPath(new URL('../../..', import.meta.url));
const SCANNED = [
  'apps/*/src',
  'packages/*/src',
  'apps/extension/package.json',
  'e2e',
  'e2e-vscode',
];
const ALLOWED = [
  'packages/protocol/src/assistant-defaults.ts',
  'packages/assistant-runtime/src/default-persona.md',
];
const SKIPPED_FOLDERS = new Set(['node_modules', 'dist', 'coverage', '.turbo']);

function expanded(root: string, pattern: string): string[] {
  const [first, ...rest] = pattern.split('/');
  if (first === undefined) return [];
  const here = first === '*' ? readdirSync(root) : [first];
  return here.flatMap((name) => {
    const path = join(root, name);
    try {
      statSync(path);
    } catch {
      return [];
    }
    return rest.length === 0 ? [path] : expanded(path, rest.join('/'));
  });
}

function filesUnder(path: string): string[] {
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path)
    .filter((name) => !SKIPPED_FOLDERS.has(name))
    .flatMap((name) => filesUnder(join(path, name)));
}

function namingTheDefault(root: string, name: string, allowed: string[]): string[] {
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${name}(?![\\p{L}\\p{N}])`, 'iu');
  return SCANNED.flatMap((each) => expanded(root, each))
    .flatMap(filesUnder)
    .map((file) => relative(root, file))
    .filter((file) => !allowed.includes(file))
    .filter((file) => pattern.test(file) || pattern.test(readFileSync(join(root, file), 'utf8')));
}

describe('the default name of the assistant', () => {
  it('appears only in the default settings and in the default persona', () => {
    expect(namingTheDefault(REPOSITORY, DEFAULT_ASSISTANT_SETTINGS.name, ALLOWED)).toEqual([]);
  });

  it('the check finds the name written by hand in a screen, in any case, and in a file name', () => {
    const root = mkdtempSync(join(tmpdir(), 'default-name-'));
    mkdirSync(join(root, 'apps', 'web', 'src'), { recursive: true });
    mkdirSync(join(root, 'e2e'), { recursive: true });
    writeFileSync(join(root, 'apps', 'web', 'src', 'Face.tsx'), 'const title = "Olá, Zorg";\n');
    writeFileSync(join(root, 'apps', 'web', 'src', 'Other.tsx'), 'const zorgon = 1;\n');
    writeFileSync(join(root, 'e2e', 'zorg.spec.ts'), '');
    expect(namingTheDefault(root, 'ZORG', []).sort()).toEqual([
      'apps/web/src/Face.tsx',
      'e2e/zorg.spec.ts',
    ]);
  });
});
