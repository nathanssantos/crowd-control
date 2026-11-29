import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ignoredFile, withKey, writeOwnerOnlyFile } from './private-files.ts';

function folder(): string {
  return realpathSync(mkdtempSync(join(tmpdir(), 'crowd-control-private-')));
}

function repository(ignored: string): string {
  const root = folder();
  execFileSync('git', ['init', '--quiet', root]);
  writeFileSync(join(root, '.gitignore'), ignored);
  return root;
}

describe('a file that may hold a secret', () => {
  it('is accepted when git ignores it', async () => {
    const root = repository('.env.local\n');
    const path = join(root, '.env.local');
    expect(await ignoredFile(root, path)).toEqual({ path, refusal: null });
  });

  it('is refused when git does not ignore it', async () => {
    const root = repository('');
    expect((await ignoredFile(root, join(root, '.env.local'))).refusal).toBe('not_ignored');
  });

  it('is refused when git already tracks it, even inside an ignored pattern', async () => {
    const root = repository('');
    writeFileSync(join(root, '.env.local'), 'A=1\n');
    execFileSync('git', ['-C', root, 'add', '.env.local']);
    writeFileSync(join(root, '.gitignore'), '.env.local\n');
    expect((await ignoredFile(root, join(root, '.env.local'))).refusal).toBe('not_ignored');
  });

  it('is refused outside the project', async () => {
    const root = repository('.env.local\n');
    expect((await ignoredFile(root, join(root, '..', 'elsewhere.env'))).refusal).toBe(
      'outside_project',
    );
  });

  it('is refused when it is a link to a file outside the project', async () => {
    const root = repository('.env.local\n');
    const outside = join(folder(), 'shared.env');
    writeFileSync(outside, '');
    symlinkSync(outside, join(root, '.env.local'));
    expect((await ignoredFile(root, join(root, '.env.local'))).refusal).toBe('outside_project');
  });

  it('is refused when it is a link to a file git does not ignore', async () => {
    const root = repository('.env.local\n');
    writeFileSync(join(root, 'visible.env'), '');
    symlinkSync(join(root, 'visible.env'), join(root, '.env.local'));
    expect((await ignoredFile(root, join(root, '.env.local'))).refusal).toBe('not_ignored');
  });

  it('is refused in a folder that is not a repository', async () => {
    const root = folder();
    expect((await ignoredFile(root, join(root, '.env.local'))).refusal).toBe('not_a_repository');
  });

  it('is readable only by its owner, also when it already existed open to everyone', () => {
    const path = join(folder(), '.env.local');
    writeFileSync(path, 'A=1\n', { mode: 0o644 });
    writeOwnerOnlyFile(path, 'A=2\n');
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(readFileSync(path, 'utf8')).toBe('A=2\n');
  });

  it('is created with its folder, readable only by its owner', () => {
    const path = join(folder(), 'config', '.env.local');
    mkdirSync(join(path, '..', '..'), { recursive: true });
    writeOwnerOnlyFile(path, 'A=2\n');
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });
});

describe('a key in an environment file', () => {
  it.each([
    ['an empty file', '', 'TOKEN=new\n'],
    ['a file without the last line break', 'OTHER=1', 'OTHER=1\nTOKEN=new\n'],
    ['a file that has the key empty', 'TOKEN=\nOTHER=1\n', 'TOKEN=new\nOTHER=1\n'],
    ['a file that has the key', '# mine\nTOKEN=old\nOTHER=1\n', '# mine\nTOKEN=new\nOTHER=1\n'],
    ['an exported key', 'export TOKEN=old\n', 'TOKEN=new\n'],
    ['the key twice', 'TOKEN=a\nOTHER=1\nTOKEN=b\n', 'TOKEN=new\nOTHER=1\n'],
    ['a commented key', '# TOKEN=old\n', '# TOKEN=old\nTOKEN=new\n'],
    ['a key with a longer name', 'TOKEN_B=1\n', 'TOKEN_B=1\nTOKEN=new\n'],
  ])('goes into %s without touching the rest', (_what, before, after) => {
    expect(withKey(before, { name: 'TOKEN', value: 'new' })).toBe(after);
  });

  it('keeps every character of the value', () => {
    expect(withKey('', { name: 'TOKEN', value: 'a$&=$1#b' })).toBe('TOKEN=a$&=$1#b\n');
  });
});
