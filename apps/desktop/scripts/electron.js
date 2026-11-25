import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);

export const ROOT = join(import.meta.dirname, '..');

export function run(program, programArguments, options = {}) {
  const { status } = spawnSync(program, programArguments, { stdio: 'inherit', ...options });
  if (status !== 0) process.exit(status ?? 1);
}

export function electronBinary() {
  const root = dirname(require.resolve('electron/package.json'));
  run(process.execPath, ['--use-system-ca', join(root, 'install.js')]);
  return require('electron');
}
