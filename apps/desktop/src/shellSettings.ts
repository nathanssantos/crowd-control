import { join, resolve } from 'node:path';
import {
  DATA_FOLDER,
  DEFAULT_PORT,
  LOOPBACK_HOST,
  MACHINE_SETTINGS_FILE,
} from '@crowd-control/protocol';

const SETTING_LINE = /^(CROWD_CONTROL_[A-Z_]+)=(.*)$/;
const HIGHEST_PORT = 65_535;

export interface ShellSettings {
  dataDirectory: string;
  port: number;
  origin: string;
  serviceVariables: Record<string, string>;
}

export function variablesIn(text: string): Record<string, string> {
  return Object.fromEntries(
    text.split('\n').flatMap((line) => {
      const found = SETTING_LINE.exec(line.trimEnd());
      return found ? [[found[1], found[2]]] : [];
    }),
  ) as Record<string, string>;
}

export function shellSettings(
  environment: NodeJS.ProcessEnv,
  home: string,
  readText: (path: string) => string,
): ShellSettings {
  const dataDirectory = resolve(environment.CROWD_CONTROL_HOME ?? join(home, DATA_FOLDER));
  const serviceVariables = {
    ...variablesIn(readText(join(dataDirectory, MACHINE_SETTINGS_FILE))),
    ...ownVariables(environment),
  };
  const port = portIn(serviceVariables.CROWD_CONTROL_PORT);
  return {
    dataDirectory,
    port,
    origin: `http://${LOOPBACK_HOST}:${String(port)}`,
    serviceVariables,
  };
}

function ownVariables(environment: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(
    Object.entries(environment).flatMap(([name, value]) =>
      value !== undefined && SETTING_LINE.test(`${name}=`) ? [[name, value]] : [],
    ),
  );
}

function portIn(text: string | undefined): number {
  const port = Number(text ?? DEFAULT_PORT);
  return Number.isInteger(port) && port >= 1 && port <= HIGHEST_PORT ? port : DEFAULT_PORT;
}
