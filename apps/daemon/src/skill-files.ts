import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const OUTPUT_LIMIT = 32 * 1024 * 1024; // 32 MB

export interface SkillFolders {
  personalSkillsDirectory: string;
}

export interface RunPythonOptions {
  cwd: string;
  timeoutMs: number;
  answersWithExitCode?: number;
}

export type RunPython = (argumentsList: string[], options: RunPythonOptions) => Promise<string>;

export interface SkillFile {
  projectPath: string;
  skill: string;
  file: string;
}

export function skillDirectoryWith(
  folders: SkillFolders,
  { projectPath, skill, file }: SkillFile,
): string | null {
  const candidates = [
    join(folders.personalSkillsDirectory, skill),
    join(projectPath, '.claude', 'skills', skill),
  ];
  return candidates.find((candidate) => existsSync(join(candidate, file))) ?? null;
}

const NO_BYTECODE = '-B';

export function pythonRunner(python: string | (() => string)): RunPython {
  return (argumentsList, { cwd, timeoutMs, answersWithExitCode }) =>
    new Promise((resolve, reject) => {
      execFile(
        typeof python === 'string' ? python : python(),
        argumentsList.includes(NO_BYTECODE) ? argumentsList : [NO_BYTECODE, ...argumentsList],
        {
          cwd,
          timeout: timeoutMs,
          maxBuffer: OUTPUT_LIMIT,
          encoding: 'utf8',
          env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
        },
        (error, stdout) => {
          const answered =
            !error ||
            (answersWithExitCode !== undefined &&
              error.code === answersWithExitCode &&
              stdout.trim().length > 0);
          if (answered) resolve(stdout);
          else reject(new Error(error.message, { cause: error }));
        },
      );
    });
}
