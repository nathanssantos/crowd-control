import { execFile } from 'node:child_process';
import { basename, delimiter } from 'node:path';

const MARK = 'crowd-control-path:';
const SHELL_TIMEOUT_MS = 5000;
const USUAL_FOLDERS = [
  '/opt/homebrew/bin',
  '/usr/local/bin',
  '/usr/bin',
  '/bin',
  '/usr/sbin',
  '/sbin',
];
const SHELLS_WITH_PROFILE: ReadonlySet<string> = new Set(['bash', 'zsh']);

export function pathIn(output: string): string | null {
  const at = output.lastIndexOf(MARK);
  if (at === -1) return null;
  const [path = ''] = output.slice(at + MARK.length).split('\n');
  return path === '' ? null : path;
}

export function searchPathFrom(
  shellPath: string | null,
  inheritedPath: string | undefined,
): string {
  if (shellPath !== null) return shellPath;
  const folders = [...(inheritedPath ?? '').split(delimiter), ...USUAL_FOLDERS];
  return [...new Set(folders.filter((folder) => folder !== ''))].join(delimiter);
}

export function pathOfLoginShell(shell: string | undefined): Promise<string | null> {
  if (shell === undefined || !SHELLS_WITH_PROFILE.has(basename(shell)))
    return Promise.resolve(null);
  return new Promise((resolve) => {
    execFile(
      shell,
      ['-l', '-i', '-c', `printf '\\n${MARK}%s\\n' "$PATH"`],
      { timeout: SHELL_TIMEOUT_MS, encoding: 'utf8' },
      (_error, stdout) => {
        resolve(pathIn(stdout));
      },
    );
  });
}
