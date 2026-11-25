import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const OUTPUT_LIMIT = 32 * 1024 * 1024; // 32 MB

export interface SkillFolders {
  personalSkillsDirectory: string;
}

export type RunPython = (
  argumentsList: string[],
  options: { cwd: string; timeoutMs: number },
) => Promise<string>;

export function skillDirectoryWith(
  folders: SkillFolders,
  projectPath: string,
  skill: string,
  file: string,
): string | null {
  const candidates = [
    join(folders.personalSkillsDirectory, skill),
    join(projectPath, '.claude', 'skills', skill),
  ];
  return candidates.find((candidate) => existsSync(join(candidate, file))) ?? null;
}

export function pythonRunner(python: string): RunPython {
  return (argumentsList, { cwd, timeoutMs }) =>
    new Promise((resolve, reject) => {
      execFile(
        python,
        argumentsList,
        { cwd, timeout: timeoutMs, maxBuffer: OUTPUT_LIMIT, encoding: 'utf8' },
        (error, stdout) => {
          if (error) reject(new Error(error.message, { cause: error }));
          else resolve(stdout);
        },
      );
    });
}
