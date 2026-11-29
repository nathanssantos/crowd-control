import { spawn } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  HelperLaunchError,
  isRunning,
  launchHelper,
  socketPaths,
  waitForExit,
} from './launcher.ts';

const folders: string[] = [];
const children: number[] = [];

function folder(): string {
  const created = mkdtempSync(join(tmpdir(), 'helper-launcher-'));
  folders.push(created);
  return created;
}

function script(name: string, body: string): string {
  const path = join(folder(), name);
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
}

const OPENS_ITS_SOCKETS = script(
  'helper',
  'printf "%s\\n" "$@" > "$2/arguments"\ntouch "$2/playback.sock"\nexec sleep 30',
);

afterEach(() => {
  for (const pid of children.splice(0)) {
    if (isRunning(pid)) process.kill(pid, 'SIGKILL');
  }
  for (const created of folders.splice(1)) rmSync(created, { recursive: true, force: true });
});

describe('launching the helper as a child', () => {
  it('passes the data folder and the owner, and returns once the sockets exist', async () => {
    const dataDirectory = join(folder(), 'data');
    const launched = await launchHelper({
      mode: 'child',
      binary: OPENS_ITS_SOCKETS,
      dataDirectory,
      ownerPid: 42,
      windowState: 'compact',
    });
    children.push(launched.pid);
    expect(launched.dataDirectory).toBe(dataDirectory);
    expect(readFileSync(join(dataDirectory, 'arguments'), 'utf8').trim().split('\n')).toEqual([
      '--data-dir',
      dataDirectory,
      '--owner-pid',
      '42',
      '--window-state',
      'compact',
    ]);
  });

  it('in test mode passes the capture file, the playback sink and the denied permissions', async () => {
    const dataDirectory = folder();
    const launched = await launchHelper({
      mode: 'test',
      binary: OPENS_ITS_SOCKETS,
      dataDirectory,
      captureFile: '/tmp/speech.wav',
      playbackSink: '/tmp/out.wav',
      denyAllPermissions: true,
    });
    children.push(launched.pid);
    expect(readFileSync(join(dataDirectory, 'arguments'), 'utf8').trim().split('\n')).toEqual([
      '--data-dir',
      dataDirectory,
      '--owner-pid',
      String(process.pid),
      '--test-mode',
      '--capture-file',
      '/tmp/speech.wav',
      '--playback-sink',
      '/tmp/out.wav',
      '--deny-all-permissions',
    ]);
  });

  it('a helper that exits before opening its sockets fails with what it wrote', async () => {
    const failing = script('failing', 'echo "no audio device" >&2\nexit 3');
    await expect(
      launchHelper({ mode: 'child', binary: failing, dataDirectory: folder() }),
    ).rejects.toThrow('the helper exited before opening its sockets: no audio device');
  });
});

describe('launching the helper as an app', () => {
  it('reads the pid the launch script prints', async () => {
    const launchScript = script('launch.sh', 'echo "starting"\necho "pid=4242"');
    await expect(
      launchHelper({ mode: 'app', launchScript, dataDirectory: folder() }),
    ).resolves.toMatchObject({ pid: 4242, child: undefined });
  });

  it('a launch script that prints no pid is an error', async () => {
    const launchScript = script('launch.sh', 'echo "started"');
    await expect(
      launchHelper({ mode: 'app', launchScript, dataDirectory: folder() }),
    ).rejects.toThrow('launch.sh printed no pid: started');
  });

  it('a launch script that fails is an error with its output', async () => {
    const launchScript = script('launch.sh', 'echo "not signed" >&2\nexit 1');
    await expect(
      launchHelper({ mode: 'app', launchScript, dataDirectory: folder() }),
    ).rejects.toBeInstanceOf(HelperLaunchError);
  });
});

describe('watching the helper process', () => {
  it('a running process is seen, and its exit is waited for', async () => {
    const child = spawn('/bin/sleep', ['30']);
    const pid = child.pid ?? 0;
    expect(isRunning(pid)).toBe(true);
    expect(await waitForExit(pid, 30)).toBe(false);
    child.kill('SIGKILL');
    expect(await waitForExit(pid, 2_000)).toBe(true);
  });

  it('names the three sockets inside the data folder', () => {
    expect(socketPaths('/data')).toEqual({
      control: '/data/control.sock',
      capture: '/data/capture.sock',
      playback: '/data/playback.sock',
    });
  });
});
