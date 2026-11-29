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

export function configFromEnvironment(environment: NodeJS.ProcessEnv): DaemonConfig {
  const port = Number(environment.CROWD_CONTROL_PORT ?? DEFAULT_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(
      `CROWD_CONTROL_PORT is not a valid port: ${environment.CROWD_CONTROL_PORT ?? ''}`,
    );
  }
  const engine = environment.CROWD_CONTROL_ENGINE ?? 'claude-code';
  if (!isEngine(engine)) {
    throw new Error(`CROWD_CONTROL_ENGINE is not one of ${ENGINES.join(', ')}: ${engine}`);
  }
  const assistant =
    environment.CROWD_CONTROL_ASSISTANT ?? (engine === 'scripted' ? 'scripted' : 'native');
  if (!isAssistantMode(assistant)) {
    throw new Error(
      `CROWD_CONTROL_ASSISTANT is not one of ${ASSISTANT_MODES.join(', ')}: ${assistant}`,
    );
  }
  const assistantBrain = environment.CROWD_CONTROL_ASSISTANT_BRAIN ?? 'real';
  if (!isAssistantBrain(assistantBrain)) {
    throw new Error(
      `CROWD_CONTROL_ASSISTANT_BRAIN is not one of ${ASSISTANT_BRAINS.join(', ')}: ${assistantBrain}`,
    );
  }
  const assistantSimulation = environment.CROWD_CONTROL_ASSISTANT_SIMULATION ?? 'off';
  if (!(ASSISTANT_SIMULATIONS as readonly string[]).includes(assistantSimulation)) {
    throw new Error(
      `CROWD_CONTROL_ASSISTANT_SIMULATION is not one of ${ASSISTANT_SIMULATIONS.join(', ')}: ${assistantSimulation}`,
    );
  }
  return {
    port,
    engine,
    assistant,
    assistantBrain,
    assistantSimulation: assistantSimulation as AssistantSimulation,
    assistantHome: optionalPath(environment.CROWD_CONTROL_ASSISTANT_HOME),
    helperBinary: optionalPath(environment.CROWD_CONTROL_HELPER_BINARY),
    helperWindowState: optionalPath(environment.CROWD_CONTROL_HELPER_WINDOW_STATE),
    ownerPid: optionalPid(environment.CROWD_CONTROL_OWNER_PID),
    systemAlerts: environment.CROWD_CONTROL_SYSTEM_ALERTS !== 'off',
    watchesSources: environment.CROWD_CONTROL_SOURCE_WATCH !== 'off',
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

function isAssistantBrain(value: string): value is AssistantBrainChoice {
  return (ASSISTANT_BRAINS as readonly string[]).includes(value);
}

function isEngine(value: string): value is Engine {
  return (ENGINES as readonly string[]).includes(value);
}

function isAssistantMode(value: string): value is AssistantMode {
  return (ASSISTANT_MODES as readonly string[]).includes(value);
}
