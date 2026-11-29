import { execFile } from 'node:child_process';
import { statSync } from 'node:fs';

const VERSION_TIMEOUT_MS = 1000 * 10; // 10 s
const VERSION_IN_TEXT = /^(\d+\.\d+\.\d+)\b/;
const PROCESS_EXISTS = 0;

export function claudeVersionOnPath(): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      // eslint-disable-next-line sonarjs/no-os-command-from-path -- finds the person's own Claude Code on their PATH
      'claude',
      ['--version'],
      { timeout: VERSION_TIMEOUT_MS, encoding: 'utf8' },
      (error, stdout) => {
        resolve(error ? null : (VERSION_IN_TEXT.exec(stdout.trim())?.[1] ?? null));
      },
    );
  });
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, PROCESS_EXISTS);
    return true;
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
}

export function modifiedAt(path: string): number | null {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return null;
  }
}

export function later(delayMs: number, task: () => void): () => void {
  const timer = setTimeout(task, delayMs);
  timer.unref();
  return () => {
    clearTimeout(timer);
  };
}
