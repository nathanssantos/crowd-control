import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ASSISTANT_MODES,
  type AssistantMode,
  DATA_FOLDER,
  DEFAULT_PORT,
} from '@crowd-control/protocol';

export { DEFAULT_PORT, LOOPBACK_HOST } from '@crowd-control/protocol';

const ENGINES = ['claude-code', 'scripted'] as const;
export type Engine = (typeof ENGINES)[number];
const ASSISTANT_BRAINS = ['real', 'echo'] as const;
const ASSISTANT_SIMULATIONS = ['off', 'voice-and-models'] as const;
export type AssistantSimulation = (typeof ASSISTANT_SIMULATIONS)[number];
export type AssistantBrainChoice = (typeof ASSISTANT_BRAINS)[number];

export interface DaemonConfig {
  port: number;
  engine: Engine;
  assistant: AssistantMode;
  assistantBrain: AssistantBrainChoice;
  assistantHome: string | null;
  assistantSimulation: AssistantSimulation;
  helperBinary: string | null;
  helperWindowState: string | null;
  ownerPid: number | null;
  systemAlerts: boolean;
  watchesSources: boolean;
  browseRoot: string;
  dataDirectory: string;
  webDistDirectory: string;
  developmentOrigins: string[];
  personalSkillsDirectory: string;
  claudeConfigDirectory: string;
  python: string;
}

function oneOf<T extends string>(
  value: string,
  { variable, choices }: { variable: string; choices: readonly T[] },
): T {
  if (!(choices as readonly string[]).includes(value)) {
    throw new Error(`${variable} is not one of ${choices.join(', ')}: ${value}`);
  }
  return value as T;
}

function portOf(environment: NodeJS.ProcessEnv): number {
  const port = Number(environment.CROWD_CONTROL_PORT ?? DEFAULT_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(
      `CROWD_CONTROL_PORT is not a valid port: ${environment.CROWD_CONTROL_PORT ?? ''}`,
    );
  }
  return port;
}

function modesOf(
  environment: NodeJS.ProcessEnv,
): Pick<DaemonConfig, 'engine' | 'assistant' | 'assistantBrain' | 'assistantSimulation'> {
  const engine = oneOf(environment.CROWD_CONTROL_ENGINE ?? 'claude-code', {
    variable: 'CROWD_CONTROL_ENGINE',
    choices: ENGINES,
  });
  const assistant = oneOf(
    environment.CROWD_CONTROL_ASSISTANT ?? (engine === 'scripted' ? 'scripted' : 'native'),
    { variable: 'CROWD_CONTROL_ASSISTANT', choices: ASSISTANT_MODES },
  );
  const assistantBrain = oneOf(environment.CROWD_CONTROL_ASSISTANT_BRAIN ?? 'real', {
    variable: 'CROWD_CONTROL_ASSISTANT_BRAIN',
    choices: ASSISTANT_BRAINS,
  });
  const assistantSimulation = oneOf(environment.CROWD_CONTROL_ASSISTANT_SIMULATION ?? 'off', {
    variable: 'CROWD_CONTROL_ASSISTANT_SIMULATION',
    choices: ASSISTANT_SIMULATIONS,
  });
  return { engine, assistant, assistantBrain, assistantSimulation };
}

function foldersOf(
  environment: NodeJS.ProcessEnv,
): Pick<
  DaemonConfig,
  | 'browseRoot'
  | 'dataDirectory'
  | 'webDistDirectory'
  | 'personalSkillsDirectory'
  | 'claudeConfigDirectory'
> {
  return {
    browseRoot: resolve(environment.CROWD_CONTROL_BROWSE_ROOT ?? homedir()),
    dataDirectory: resolve(environment.CROWD_CONTROL_HOME ?? join(homedir(), DATA_FOLDER)),
    webDistDirectory: resolve(
      environment.CROWD_CONTROL_WEB_DIST ??
        fileURLToPath(new URL('../../web/dist', import.meta.url)),
    ),
    personalSkillsDirectory: resolve(
      environment.CROWD_CONTROL_PERSONAL_SKILLS ?? join(homedir(), '.claude', 'skills'),
    ),
    claudeConfigDirectory: resolve(environment.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude')),
  };
}

export function configFromEnvironment(environment: NodeJS.ProcessEnv): DaemonConfig {
  const port = portOf(environment);
  return {
    port,
    ...modesOf(environment),
    assistantHome: optionalPath(environment.CROWD_CONTROL_ASSISTANT_HOME),
    helperBinary: optionalPath(environment.CROWD_CONTROL_HELPER_BINARY),
    helperWindowState: optionalPath(environment.CROWD_CONTROL_HELPER_WINDOW_STATE),
    ownerPid: optionalPid(environment.CROWD_CONTROL_OWNER_PID),
    systemAlerts: environment.CROWD_CONTROL_SYSTEM_ALERTS !== 'off',
    watchesSources: environment.CROWD_CONTROL_SOURCE_WATCH !== 'off',
    ...foldersOf(environment),
    python: environment.CROWD_CONTROL_PYTHON ?? 'python3',
    developmentOrigins: (environment.CROWD_CONTROL_DEV_ORIGINS ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0),
  };
}

function optionalPid(value: string | undefined): number | null {
  if (value === undefined || value === '') return null;
  const pid = Number(value);
  if (!Number.isInteger(pid) || pid <= 0) {
    throw new Error(`CROWD_CONTROL_OWNER_PID is not a process id: ${value}`);
  }
  return pid;
}

function optionalPath(value: string | undefined): string | null {
  return value === undefined || value === '' ? null : resolve(value);
}
