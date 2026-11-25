import { join } from 'node:path';
import type { AgentRuntime } from '@crowd-control/agent-runtime';
import { OBSERVATION_ROUTE, OBSERVATION_SECRET_HEADER } from '@crowd-control/protocol';
import { type DaemonConfig, LOOPBACK_HOST } from '../config.ts';
import { createHookInstaller, type HookInstaller } from '../observation/hook-installer.ts';
import { claudeVersionOnPath, isAlive, later, modifiedAt } from '../observation/machine.ts';
import { OLDEST_CLAUDE_VERSION } from '../observation/observation-hooks.ts';
import { createTerminalWatch, type TerminalWatch } from '../observation/terminal-watch.ts';
import { holdsSecret, loadOrCreateHookSecret } from '../security.ts';
import type { SessionManager } from '../session-manager.ts';
import { createWorktreeReader, type WorktreeReader, worktreeReaderOptions } from './worktrees.ts';

const CONVERSATIONS_FOLDER = 'projects';
const SETTINGS_FILE = 'settings.json';

export interface FleetServices {
  terminals: TerminalWatch;
  hooks: HookInstaller;
  holdsHookSecret: (candidate: string | undefined) => boolean;
  worktrees: WorktreeReader;
}

export interface FleetServicesOptions {
  config: DaemonConfig;
  manager: SessionManager;
  runtime: AgentRuntime;
  now: () => Date;
}

export function createFleetServices({
  config,
  manager,
  runtime,
  now,
}: FleetServicesOptions): FleetServices {
  const hookSecret = loadOrCreateHookSecret(config.dataDirectory);
  const terminals = createTerminalWatch({
    projects: () => manager.knownProjects(),
    known: () => manager.snapshot().terminals,
    drivenByThePanel: (terminalId) => manager.drivesConversation(terminalId),
    record: (session) => {
      manager.recordTerminal(session);
    },
    forget: (terminalId) => {
      manager.forgetTerminal(terminalId);
    },
    call: (projectId) => {
      manager.callForTerminal(projectId);
    },
    titleOf: (directory, terminalId) => runtime.conversationTitle(directory, terminalId),
    isAlive,
    modifiedAt,
    transcriptsRoot: join(config.claudeConfigDirectory, CONVERSATIONS_FOLDER),
    now,
    later,
  });
  return {
    terminals,
    hooks: createHookInstaller({
      settingsFile: join(config.claudeConfigDirectory, SETTINGS_FILE),
      dataDirectory: config.dataDirectory,
      delivery: {
        address: `http://${LOOPBACK_HOST}:${config.port}${OBSERVATION_ROUTE}`,
        secretHeader: OBSERVATION_SECRET_HEADER,
        secret: hookSecret,
      },
      now,
      claudeVersion:
        config.engine === 'scripted'
          ? () => Promise.resolve(OLDEST_CLAUDE_VERSION)
          : claudeVersionOnPath,
      lastEventAt: terminals.lastEventAt,
    }),
    holdsHookSecret: holdsSecret(hookSecret),
    worktrees: createWorktreeReader(
      worktreeReaderOptions(config, (directory) => manager.sessionsIn(directory)),
    ),
  };
}
