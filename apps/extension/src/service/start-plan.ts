import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { quotedForShell } from '../accounts/shell.ts';

const LAUNCHER = ['bin', 'crowd-control'];
const NODE_VERSION_FILE = '.nvmrc';
const NVM_NODE = ['versions', 'node'];

export type StartPlan =
  | { kind: 'command'; command: string }
  | { kind: 'no_command' }
  | { kind: 'no_node'; wanted: string };

export interface MachineView {
  exists: (path: string) => boolean;
  readText: (path: string) => string | null;
  nodeVersionOnPath: () => string | null;
  nvmDirectory: string;
}

export interface StartPlanInput {
  commandSetting: string;
  repositorySetting: string;
  packagedRepository: string | null;
  extensionPath: string;
  machine: MachineView;
}

function launcherOf(repository: string): string {
  return join(repository, ...LAUNCHER);
}

export function repositoryOf(input: Omit<StartPlanInput, 'commandSetting'>): string | null {
  const candidates = [
    input.repositorySetting.trim(),
    input.packagedRepository ?? '',
    resolve(input.extensionPath, '..', '..'),
  ].filter((candidate) => candidate !== '');
  return candidates.find((candidate) => input.machine.exists(launcherOf(candidate))) ?? null;
}

export function nodeMissing(repository: string, machine: MachineView): string | null {
  const wanted = machine.readText(join(repository, NODE_VERSION_FILE))?.trim() ?? '';
  if (wanted === '') return null;
  if (machine.exists(join(machine.nvmDirectory, ...NVM_NODE, `v${wanted}`, 'bin', 'node')))
    return null;
  return machine.nodeVersionOnPath()?.trim().replace(/^v/u, '') === wanted ? null : wanted;
}

export function startPlanOf(input: StartPlanInput): StartPlan {
  const configured = input.commandSetting.trim();
  if (configured !== '') return { kind: 'command', command: configured };
  const repository = repositoryOf(input);
  if (repository === null) return { kind: 'no_command' };
  const wanted = nodeMissing(repository, input.machine);
  if (wanted !== null) return { kind: 'no_node', wanted };
  return { kind: 'command', command: quotedForShell(launcherOf(repository)) };
}

export function machineView(
  environment: Readonly<Record<string, string | undefined>>,
): MachineView {
  return {
    exists: existsSync,
    readText: (path) => {
      try {
        return readFileSync(path, 'utf8');
      } catch {
        return null;
      }
    },
    nodeVersionOnPath: () => {
      try {
        // eslint-disable-next-line sonarjs/no-os-command-from-path -- checks the node the person's PATH would start the service with
        return execFileSync('node', ['--version'], { encoding: 'utf8', timeout: 5000 });
      } catch {
        return null;
      }
    },
    nvmDirectory: environment.NVM_DIR ?? join(homedir(), '.nvm'),
  };
}
