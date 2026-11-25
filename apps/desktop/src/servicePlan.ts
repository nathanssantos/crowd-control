import { join } from 'node:path';
import type { ShellSettings } from './shellSettings.ts';

export interface ServicePlan {
  file: string;
  arguments: string[];
  directory: string;
  environment: Record<string, string>;
}

export interface PlanOptions {
  packaged: boolean;
  resourcesDirectory: string;
  repositoryDirectory: string;
  executable: string;
  node: string;
  settings: ShellSettings;
  parentEnvironment: NodeJS.ProcessEnv;
  searchPath: string;
}

const RUN_AS_NODE = 'ELECTRON_RUN_AS_NODE';
const SHELL_ONLY = /^(?:ELECTRON_|CHROME_|GOOGLE_)/;

export function servicePlan(options: PlanOptions): ServicePlan {
  const { settings } = options;
  const environment = {
    ...inherited(options.parentEnvironment),
    ...settings.serviceVariables,
    PATH: options.searchPath,
    CROWD_CONTROL_HOME: settings.dataDirectory,
    CROWD_CONTROL_PORT: String(settings.port),
  };
  if (!options.packaged) {
    return {
      file: options.node,
      arguments: ['--import', 'tsx', 'src/main.ts'],
      directory: join(options.repositoryDirectory, 'apps', 'daemon'),
      environment,
    };
  }
  const directory = join(options.resourcesDirectory, 'service');
  return {
    file: options.executable,
    arguments: [join(directory, 'dist', 'entry.js')],
    directory,
    environment: {
      ...environment,
      [RUN_AS_NODE]: '1',
      CROWD_CONTROL_WEB_DIST: join(options.resourcesDirectory, 'web'),
    },
  };
}

function inherited(parent: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(
    Object.entries(parent).flatMap(([name, value]) =>
      value === undefined || SHELL_ONLY.test(name) ? [] : [[name, value]],
    ),
  );
}
