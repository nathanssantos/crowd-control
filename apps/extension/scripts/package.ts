import { execFileSync } from 'node:child_process';
import { copyFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { build } from 'esbuild';

const extension = resolve(import.meta.dirname, '..');
const repository = resolve(extension, '..', '..');
const packagePath = resolve(extension, 'dist', 'crowd-control.vsix');

await build({
  entryPoints: [resolve(extension, 'src', 'vscode', 'extension.ts')],
  outfile: resolve(extension, 'dist', 'extension.cjs'),
  bundle: true,
  minify: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['vscode', 'bufferutil', 'utf-8-validate'],
  define: { 'process.env.CROWD_CONTROL_PACKAGED_REPOSITORY': JSON.stringify(repository) },
});

copyFileSync(
  resolve(repository, 'THIRD_PARTY_NOTICES.md'),
  resolve(extension, 'dist', 'THIRD_PARTY_NOTICES.md'),
);

execFileSync(
  'pnpm',
  [
    'exec',
    'vsce',
    'package',
    '--no-dependencies',
    '--skip-license',
    '--allow-missing-repository',
    '--out',
    packagePath,
  ],
  { cwd: extension, stdio: 'inherit' },
);

process.stdout.write(`${packagePath} ${String(statSync(packagePath).size)} bytes\n`);
