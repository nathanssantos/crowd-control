import { join } from 'node:path';
import { TERMINALS_STREAM } from '@crowd-control/protocol';
import type { DaemonConfig } from './config.ts';
import type { AccountFolders } from './account-folders.ts';
import { type ConnectionsReader, createConnections } from './connections.ts';
import type { EventStore } from './event-store.ts';
import { createMachineChecker, type MachineChecker, type RunProgram } from './machine-check.ts';
import type { SpawnPty } from './pty.ts';
import type { SessionManager } from './session-manager.ts';
import { createSetupBridge } from './setup-bridge.ts';
import type { SetupCheck } from './setup-check.ts';
import { createSetupDesk, type SetupDesk } from './setup-details.ts';
import type { RunPython } from './skill-files.ts';
import { terminalCommands } from './terminal-commands.ts';
import { createTerminals, type Terminals, terminalShell } from './terminals.ts';

export interface SetupServices {
  desk: SetupDesk;
  connections: ConnectionsReader;
  machine: MachineChecker;
  terminals: Terminals;
}

export interface SetupServicesOptions {
  config: Pick<DaemonConfig, 'browseRoot' | 'dataDirectory' | 'personalSkillsDirectory' | 'python'>;
  manager: SessionManager;
  store: EventStore;
  setup: SetupCheck;
  accountFolders: Pick<AccountFolders, 'loginCommand'>;
  runPython: RunPython;
  spawnPty: SpawnPty;
  parentEnvironment: NodeJS.ProcessEnv;
  newId: () => string;
  now: () => Date;
  runProgram?: RunProgram;
}

export function createSetupServices(options: SetupServicesOptions): SetupServices {
  const { config, manager, store } = options;
  const settings = () => manager.snapshot().settings;
  const bridge = createSetupBridge({
    run: options.runPython,
    personalSkillsDirectory: config.personalSkillsDirectory,
  });
  return {
    desk: createSetupDesk({
      bridge,
      record: (event) => store.append(event),
    }),
    connections: createConnections({
      bridge,
      run: options.runPython,
      personalSkillsDirectory: config.personalSkillsDirectory,
      now: options.now,
    }),
    machine: createMachineChecker({
      searchPath: () => options.parentEnvironment.PATH ?? '',
      pythonInUse: () => settings().skillsPython ?? config.python,
      projectsFolder: () => {
        const chosen = settings().projectsFolder;
        return { path: chosen ?? config.browseRoot, chosen: chosen !== undefined };
      },
      now: options.now,
      ...(options.runProgram ? { run: options.runProgram } : {}),
    }),
    terminals: createTerminals({
      commandFor: terminalCommands({
        workspace: () => manager.snapshot(),
        projectPath: (projectId) => manager.projectPath(projectId),
        accountFolders: options.accountFolders,
        setup: options.setup,
        loginDirectory: join(config.dataDirectory, 'terminal'),
      }),
      spawn: options.spawnPty,
      shell: terminalShell(options.parentEnvironment),
      parentEnvironment: options.parentEnvironment,
      newId: options.newId,
      record: (event) => store.append(event),
      recorded: () => store.readStream(TERMINALS_STREAM, 0),
    }),
  };
}
