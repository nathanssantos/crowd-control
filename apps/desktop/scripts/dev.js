import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { electronBinary, ROOT, run } from './electron.js';

run('pnpm', ['--filter', '@crowd-control/web', 'build'], { cwd: join(ROOT, '..', '..') });
run('pnpm', ['bundle'], { cwd: ROOT });
const shell = spawnSync(electronBinary(), [ROOT], { stdio: 'inherit', cwd: ROOT });
process.exitCode = shell.status ?? 1;
