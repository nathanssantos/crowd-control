import { execFile } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';
import type { MachineCheck, PythonCandidate } from '@crowd-control/protocol';
import { z } from 'zod';
import { isDirectory, listDirectory } from './directories.ts';
import { Refused } from './session-manager.ts';

const PROBE_TIMEOUT_MS = 1000 * 15; // 15 s
const CLAUDE_PROGRAM = 'claude';
const APPLE_PYTHON = '/usr/bin/python3';
const USUAL_PYTHONS = [
  'python3',
  APPLE_PYTHON,
  '/opt/homebrew/bin/python3',
  '/usr/local/bin/python3',
];
const TEAM_ADAPTER = join('.claude', 'projeto.json');
const PYTHON_PROBE =
  'import json,sys;print(json.dumps({"path":sys.executable,"version":sys.version.split()[0]}))';
const OLDEST_PYTHON = [3, 9] as const;

const pythonAnswerSchema = z.object({ path: z.string().min(1), version: z.string() });

export type RunProgram = (file: string, argumentsList: string[]) => Promise<string | null>;

export interface MachineCheckOptions {
  run?: RunProgram;
  searchPath: () => string;
  pythonInUse: () => string;
  projectsFolder: () => { path: string; chosen: boolean };
  now: () => Date;
  platform?: NodeJS.Platform;
}

export interface MachineChecker {
  check: () => Promise<MachineCheck>;
  acceptPython: (path: string) => Promise<string>;
  acceptProjectsFolder: (path: string) => string;
}

export function createMachineChecker(options: MachineCheckOptions): MachineChecker {
  const run = options.run ?? runProgram;
  const platform = options.platform ?? process.platform;

  async function candidates(): Promise<PythonCandidate[]> {
    const found = new Map<string, PythonCandidate>();
    const appleIsReady = platform !== 'darwin' || (await run('xcode-select', ['-p'])) !== null;
    for (const program of new Set([options.pythonInUse(), ...USUAL_PYTHONS])) {
      const path = isAbsolute(program) ? program : locate(program, options.searchPath());
      if (path === null || !existsSync(path)) continue;
      if (path === APPLE_PYTHON && !appleIsReady) continue;
      const candidate = await probedPython(run, path);
      const place = realpathSync(path);
      if (candidate && !found.has(place)) found.set(place, candidate);
    }
    return [...found.values()];
  }

  return {
    async check() {
      const claude = locate(CLAUDE_PROGRAM, options.searchPath());
      const [version, pythons] = await Promise.all([
        claude === null ? null : run(claude, ['--version']),
        candidates(),
      ]);
      const inUse = options.pythonInUse();
      const inUsePath = isAbsolute(inUse) ? inUse : locate(inUse, options.searchPath());
      const folder = options.projectsFolder();
      return {
        checkedAt: options.now().toISOString(),
        claudeCode: { path: claude, version: versionIn(version) },
        python: {
          inUse,
          found: pythons.find((candidate) => candidate.path === inUsePath) ?? null,
          candidates: pythons,
        },
        projectsFolder: folder,
        adaptedProjects: adaptedProjectsIn(folder.path),
      };
    },

    async acceptPython(path) {
      const known = (await candidates()).find((candidate) => candidate.path === path);
      if (!known) throw new Refused('This Python is not one the panel found on this machine.');
      if (!known.supported) throw new Refused('This Python is too old for the skills.');
      return known.path;
    },

    acceptProjectsFolder(path) {
      if (!isAbsolute(path) || !isDirectory(path)) throw new Refused('This folder does not exist.');
      return path;
    },
  };
}

function adaptedProjectsIn(folder: string): MachineCheck['adaptedProjects'] {
  if (!isDirectory(folder)) return [];
  return listDirectory(folder, folder)
    .entries.filter((entry) => existsSync(join(entry.path, TEAM_ADAPTER)))
    .map(({ name, path }) => ({ name, path }));
}

export function locate(program: string, searchPath: string): string | null {
  const places = searchPath.split(delimiter).filter((folder) => isAbsolute(folder));
  const found = places.map((folder) => join(folder, program)).find((path) => existsSync(path));
  return found ?? null;
}

async function probedPython(run: RunProgram, path: string): Promise<PythonCandidate | null> {
  const answer = await run(path, ['-I', '-B', '-c', PYTHON_PROBE]);
  if (answer === null) return null;
  try {
    const { version } = pythonAnswerSchema.parse(JSON.parse(answer));
    return { path, version, supported: isSupported(version) };
  } catch {
    return null;
  }
}

function isSupported(version: string): boolean {
  const [major = 0, minor = 0] = version.split('.').map(Number);
  const [oldestMajor, oldestMinor] = OLDEST_PYTHON;
  return major > oldestMajor || (major === oldestMajor && minor >= oldestMinor);
}

function versionIn(output: string | null): string | null {
  return output === null ? null : (/\d+\.\d+\.\d+/.exec(output)?.[0] ?? null);
}

const runProgram: RunProgram = (file, argumentsList) =>
  new Promise((resolve) => {
    execFile(
      file,
      argumentsList,
      { timeout: PROBE_TIMEOUT_MS, encoding: 'utf8' },
      (error, stdout) => {
        resolve(error ? null : stdout);
      },
    );
  });
