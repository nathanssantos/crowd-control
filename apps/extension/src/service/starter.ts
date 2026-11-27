import { spawn } from 'node:child_process';
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync } from 'node:fs';
import { join } from 'node:path';
import { HOME_VARIABLE } from './data-folder.ts';

const SERVICE_LOG_FILE = 'service.log';
const OWNER_ONLY_DIRECTORY = 0o700;
const OWNER_ONLY_FILE = 0o600;
const REPOSITORY_LAUNCHER = ['..', '..', 'bin', 'crowd-control'];

export function serviceCommandOf(setting: string, extensionPath: string): string | null {
  const configured = setting.trim();
  if (configured !== '') return configured;
  const launcher = join(extensionPath, ...REPOSITORY_LAUNCHER);
  return existsSync(launcher) ? quotedForShell(launcher) : null;
}

export interface StartRequest {
  command: string;
  folder: string;
  environment: Readonly<Record<string, string | undefined>>;
}

export type Spawner = (request: StartRequest, logFile: string) => void;

export function startService(request: StartRequest, spawner: Spawner = spawnDetached): string {
  mkdirSync(request.folder, { recursive: true, mode: OWNER_ONLY_DIRECTORY });
  const logFile = join(request.folder, SERVICE_LOG_FILE);
  spawner(request, logFile);
  return logFile;
}

export function spawnDetached(request: StartRequest, logFile: string): void {
  const log = openSync(logFile, 'a', OWNER_ONLY_FILE);
  try {
    const child = spawn(request.command, {
      shell: true,
      detached: true,
      cwd: request.folder,
      stdio: ['ignore', log, log],
      env: { ...request.environment, [HOME_VARIABLE]: request.folder },
    });
    child.on('error', (error) => {
      appendFileSync(logFile, `${error.message}\n`);
    });
    child.unref();
  } finally {
    closeSync(log);
  }
}

function quotedForShell(path: string): string {
  return `'${path.replaceAll("'", `'\\''`)}'`;
}
