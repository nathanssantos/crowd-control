import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { spawnDetached, startService, type StartRequest } from './starter.ts';

function sandbox(): string {
  return mkdtempSync(join(tmpdir(), 'crowd-control-start-'));
}

describe('starting the service', () => {
  it('creates the data folder, only for its owner, and logs into it', () => {
    const folder = join(sandbox(), 'home');
    const calls: [StartRequest, string][] = [];
    const logFile = startService({ command: 'run', folder, environment: {} }, (request, log) =>
      calls.push([request, log]),
    );
    expect(logFile).toBe(join(folder, 'service.log'));
    expect(calls).toEqual([[{ command: 'run', folder, environment: {} }, logFile]]);
    expect(statSync(folder).mode & 0o777).toBe(0o700);
  });

  it('runs the command detached, in the data folder, with CROWD_CONTROL_HOME set to it', async () => {
    const folder = sandbox();
    const proof = join(folder, 'proof.txt');
    const logFile = join(folder, 'service.log');
    spawnDetached(
      {
        command: `printf '%s|%s' "$CROWD_CONTROL_HOME" "$PWD" > proof.txt; echo started`,
        folder,
        environment: { PATH: process.env.PATH, CROWD_CONTROL_HOME: '/the/real/home' },
      },
      logFile,
    );
    await expect.poll(() => existsSync(proof) && readFileSync(proof, 'utf8')).toMatch(/\|/);
    const [home, directory] = readFileSync(proof, 'utf8').split('|');
    expect(home).toBe(folder);
    expect(directory?.endsWith(folder.split('/').at(-1) ?? '')).toBe(true);
    await expect.poll(() => readFileSync(logFile, 'utf8')).toBe('started\n');
  });

  it('writes into the log why the command could not even start', async () => {
    const logFile = join(sandbox(), 'service.log');
    spawnDetached(
      { command: 'true', folder: join(sandbox(), 'missing'), environment: {} },
      logFile,
    );
    await expect.poll(() => readFileSync(logFile, 'utf8')).toContain('ENOENT');
  });
});
