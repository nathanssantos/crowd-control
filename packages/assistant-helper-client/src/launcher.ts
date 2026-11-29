import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const runFile = promisify(execFile);
const BASH = '/bin/bash';

export const SOCKET_NAMES = {
  control: 'control.sock',
  capture: 'capture.sock',
  playback: 'playback.sock',
} as const;

export type HelperLaunch =
  | {
      mode: 'app';
      launchScript: string;
      dataDirectory: string;
      ownerPid?: number;
      windowState?: string;
    }
  | {
      mode: 'child';
      binary: string;
      dataDirectory: string;
      ownerPid?: number;
      windowState?: string;
    }
  | {
      mode: 'test';
      binary: string;
      dataDirectory: string;
      ownerPid?: number;
      windowState?: string;
      captureFile?: string;
      playbackSink?: string;
      denyAllPermissions?: boolean;
    };

export interface LaunchedHelper {
  pid: number;
  dataDirectory: string;
  child: ChildProcess | undefined;
}

export class HelperLaunchError extends Error {
  override readonly name = 'HelperLaunchError';
}

const SOCKETS_TIMEOUT_MS = 10_000;
const POLL_MS = 20;

export function socketPaths(dataDirectory: string): Record<keyof typeof SOCKET_NAMES, string> {
  return {
    control: join(dataDirectory, SOCKET_NAMES.control),
    capture: join(dataDirectory, SOCKET_NAMES.capture),
    playback: join(dataDirectory, SOCKET_NAMES.playback),
  };
}

export async function launchHelper(launch: HelperLaunch): Promise<LaunchedHelper> {
  await mkdir(launch.dataDirectory, { recursive: true, mode: 0o700 });
  const ownerPid = launch.ownerPid ?? process.pid;
  const windowState =
    launch.windowState === undefined ? [] : ['--window-state', launch.windowState];
  if (launch.mode === 'app') {
    return launchApp(launch, [...ownerArguments(ownerPid), ...windowState]);
  }
  const args = [
    '--data-dir',
    launch.dataDirectory,
    '--owner-pid',
    String(ownerPid),
    ...windowState,
  ];
  if (launch.mode === 'test') {
    args.push('--test-mode');
    if (launch.captureFile !== undefined) args.push('--capture-file', launch.captureFile);
    if (launch.playbackSink !== undefined) args.push('--playback-sink', launch.playbackSink);
    if (launch.denyAllPermissions === true) args.push('--deny-all-permissions');
  }
  const child = spawn(launch.binary, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (text: string) => {
    stderr += text;
  });
  const pid = child.pid;
  if (pid === undefined) throw new HelperLaunchError(`the helper did not start: ${launch.binary}`);
  await waitForSockets(launch.dataDirectory, {
    exited: () => child.exitCode !== null || child.signalCode !== null,
    log: () => stderr,
  });
  return { pid, dataDirectory: launch.dataDirectory, child };
}

function ownerArguments(ownerPid: number): string[] {
  return ['--owner-pid', String(ownerPid)];
}

async function launchApp(
  launch: { launchScript: string; dataDirectory: string },
  extra: string[],
): Promise<LaunchedHelper> {
  const output = await launchScriptOutput([launch.launchScript, launch.dataDirectory, ...extra]);
  const pid = Number(/^pid=(\d+)$/m.exec(output)?.[1]);
  if (!Number.isInteger(pid) || pid <= 0)
    throw new HelperLaunchError(`launch.sh printed no pid: ${output}`);
  return { pid, dataDirectory: launch.dataDirectory, child: undefined };
}

async function launchScriptOutput(args: string[]): Promise<string> {
  try {
    const { stdout } = await runFile(BASH, args);
    return stdout;
  } catch (error) {
    const failure = error as Error & { stderr?: string };
    const detail =
      failure.stderr === undefined || failure.stderr === '' ? failure.message : failure.stderr;
    throw new HelperLaunchError(`launch.sh failed: ${detail}`);
  }
}

interface SocketsWatch {
  exited: () => boolean;
  log: () => string;
}

async function waitForSockets(dataDirectory: string, { exited, log }: SocketsWatch): Promise<void> {
  const deadline = Date.now() + SOCKETS_TIMEOUT_MS;
  const playback = socketPaths(dataDirectory).playback;
  while (Date.now() < deadline) {
    if (await exists(playback)) return;
    if (exited())
      throw new HelperLaunchError(`the helper exited before opening its sockets: ${log()}`);
    await delay(POLL_MS);
  }
  throw new HelperLaunchError(
    `the helper did not open its sockets in ${SOCKETS_TIMEOUT_MS} ms: ${log()}`,
  );
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

export function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export async function waitForExit(pid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isRunning(pid)) return true;
    await delay(POLL_MS);
  }
  return !isRunning(pid);
}
