import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SERVICE_FILE } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { announceService, withdrawService } from './service-file.ts';

const RECORD = { pid: 4242, port: 4317, startedAt: '2026-11-25T12:00:00.000Z' };

function dataDirectory(): string {
  return mkdtempSync(join(tmpdir(), 'crowd-control-service-'));
}

describe('the note the running service leaves', () => {
  it('says which process answers on which port, and only its owner reads it', () => {
    const directory = dataDirectory();
    announceService(directory, RECORD);
    const file = join(directory, SERVICE_FILE);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(RECORD);
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it('leaves with the service', () => {
    const directory = dataDirectory();
    announceService(directory, RECORD);
    withdrawService(directory, RECORD.pid);
    expect(existsSync(join(directory, SERVICE_FILE))).toBe(false);
  });

  it('stays when another service took its place', () => {
    const directory = dataDirectory();
    announceService(directory, { ...RECORD, pid: 5151 });
    withdrawService(directory, RECORD.pid);
    expect(existsSync(join(directory, SERVICE_FILE))).toBe(true);
  });

  it('a note that is missing or broken does not stop the service from ending', () => {
    const directory = dataDirectory();
    withdrawService(directory, RECORD.pid);
    writeFileSync(join(directory, SERVICE_FILE), 'not json');
    withdrawService(directory, RECORD.pid);
    expect(existsSync(join(directory, SERVICE_FILE))).toBe(true);
  });
});
