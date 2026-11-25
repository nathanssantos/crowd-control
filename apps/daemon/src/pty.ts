import { accessSync, chmodSync, constants, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { spawn } from 'node-pty';

const EXECUTABLE = 0o755;
const require = createRequire(import.meta.url);

export interface PtyRequest {
  file: string;
  arguments: string[];
  directory: string;
  environment: Record<string, string>;
  columns: number;
  rows: number;
}

export interface PtyProcess {
  onOutput: (listener: (data: string) => void) => void;
  onExit: (listener: (exitCode: number) => void) => void;
  write: (data: string) => void;
  resize: (columns: number, rows: number) => void;
  kill: () => void;
}

export type SpawnPty = (request: PtyRequest) => PtyProcess;

function spawnHelperPath(platform: string, architecture: string): string {
  const root = dirname(require.resolve('node-pty/package.json'));
  return join(root, 'prebuilds', `${platform}-${architecture}`, 'spawn-helper');
}

function letSpawnHelperRun(): void {
  const helper = spawnHelperPath(process.platform, process.arch);
  if (!existsSync(helper)) return;
  try {
    accessSync(helper, constants.X_OK);
  } catch {
    chmodSync(helper, EXECUTABLE);
  }
}

export const spawnNodePty: SpawnPty = (request) => {
  letSpawnHelperRun();
  const terminal = spawn(request.file, request.arguments, {
    name: 'xterm-256color',
    cwd: request.directory,
    env: request.environment,
    cols: request.columns,
    rows: request.rows,
  });
  return {
    onOutput: (listener) => {
      terminal.onData(listener);
    },
    onExit: (listener) => {
      terminal.onExit(({ exitCode }) => {
        listener(exitCode);
      });
    },
    write: (data) => {
      terminal.write(data);
    },
    resize: (columns, rows) => {
      terminal.resize(columns, rows);
    },
    kill: () => {
      terminal.kill();
    },
  };
};
