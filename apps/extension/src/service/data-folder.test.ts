import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dataFolderOf, readServiceRecord, readToken } from './data-folder.ts';

const HOME = '/Users/someone';

function folder(): string {
  return mkdtempSync(join(tmpdir(), 'crowd-control-folder-'));
}

describe('the data folder of the service', () => {
  it('follows CROWD_CONTROL_HOME before the setting', () => {
    expect(
      dataFolderOf({
        environment: { CROWD_CONTROL_HOME: '/tmp/e2e/home' },
        setting: '/elsewhere',
        homeDirectory: HOME,
      }),
    ).toBe('/tmp/e2e/home');
  });

  it('follows the setting when the variable is empty', () => {
    expect(
      dataFolderOf({
        environment: { CROWD_CONTROL_HOME: '  ' },
        setting: '/data/crowd',
        homeDirectory: HOME,
      }),
    ).toBe('/data/crowd');
  });

  it('reads a leading tilde of the setting as the home folder', () => {
    expect(dataFolderOf({ environment: {}, setting: '~/cc', homeDirectory: HOME })).toBe(
      '/Users/someone/cc',
    );
    expect(dataFolderOf({ environment: {}, setting: '~', homeDirectory: HOME })).toBe(HOME);
  });

  it('reads a relative setting from the home folder', () => {
    expect(dataFolderOf({ environment: {}, setting: 'cc-data', homeDirectory: HOME })).toBe(
      '/Users/someone/cc-data',
    );
  });

  it('falls back to ~/.crowd-control', () => {
    expect(dataFolderOf({ environment: {}, setting: '', homeDirectory: HOME })).toBe(
      '/Users/someone/.crowd-control',
    );
  });
});

describe('the files the service leaves in its folder', () => {
  it('reads the announced service', () => {
    const where = folder();
    writeFileSync(
      join(where, 'service.json'),
      '{"pid":321,"port":4341,"startedAt":"2026-11-27T12:00:00.000Z"}\n',
    );
    expect(readServiceRecord(where)).toEqual({
      pid: 321,
      port: 4341,
      startedAt: '2026-11-27T12:00:00.000Z',
    });
  });

  it('has no service when the file is missing, broken or of another shape', () => {
    const where = folder();
    expect(readServiceRecord(where)).toBeNull();
    writeFileSync(join(where, 'service.json'), '{"pid":');
    expect(readServiceRecord(where)).toBeNull();
    writeFileSync(join(where, 'service.json'), '{"pid":"321"}');
    expect(readServiceRecord(where)).toBeNull();
  });

  it('reads the token without the line break, and none when it is missing or blank', () => {
    const where = folder();
    expect(readToken(where)).toBeNull();
    writeFileSync(join(where, 'token'), '\n');
    expect(readToken(where)).toBeNull();
    writeFileSync(join(where, 'token'), 'the-token\n');
    expect(readToken(where)).toBe('the-token');
  });
});
