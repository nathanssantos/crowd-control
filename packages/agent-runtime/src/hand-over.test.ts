import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkHandOver } from './hand-over.ts';

function project(): string {
  const cwd = mkdtempSync(join(tmpdir(), 'hand-over-'));
  mkdirSync(join(cwd, 'out'));
  writeFileSync(join(cwd, 'out', 'report.pdf'), 'pdf');
  return cwd;
}

describe('what the agent may hand over', () => {
  it('a file that exists, by a path relative to the project or absolute', () => {
    const cwd = project();
    expect(checkHandOver(cwd, { title: 'Report', path: 'out/report.pdf' })).toEqual({ ok: true });
    expect(checkHandOver(cwd, { title: 'Report', path: join(cwd, 'out', 'report.pdf') })).toEqual({
      ok: true,
    });
  });

  it('a file that is not there is refused with the path, so the agent can fix it', () => {
    expect(checkHandOver(project(), { title: 'Report', path: 'out/missing.pdf' })).toEqual({
      ok: false,
      message: 'There is no file at out/missing.pdf.',
    });
  });

  it('a folder is refused: one file at a time', () => {
    const check = checkHandOver(project(), { title: 'Out', path: 'out' });
    expect(check).toMatchObject({ ok: false });
  });

  it('an http or https address', () => {
    expect(checkHandOver(project(), { title: 'Page', url: 'https://pages.test/a1' })).toEqual({
      ok: true,
    });
  });

  it('anything else in the place of an address is refused', () => {
    expect(checkHandOver(project(), { title: 'Page', url: 'file:///etc/hosts' })).toMatchObject({
      ok: false,
    });
    expect(checkHandOver(project(), { title: 'Page', url: 'not an address' })).toMatchObject({
      ok: false,
    });
  });

  it('a path and an address together, or neither, is refused', () => {
    const cwd = project();
    expect(
      checkHandOver(cwd, { title: 'Both', path: 'out/report.pdf', url: 'https://pages.test/a1' }),
    ).toMatchObject({ ok: false });
    expect(checkHandOver(cwd, { title: 'Neither' })).toMatchObject({ ok: false });
    expect(checkHandOver(cwd, { title: 'Blank', path: '  ' })).toMatchObject({ ok: false });
  });
});
