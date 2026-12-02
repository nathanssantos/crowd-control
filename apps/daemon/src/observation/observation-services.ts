import { join } from 'node:path';
import { OBSERVATION_ROUTE, OBSERVATION_SECRET_HEADER } from '@crowd-control/protocol';
import { type DaemonConfig, LOOPBACK_HOST } from '../config.ts';
import { holdsSecret, loadOrCreateHookSecret } from '../security.ts';
import type { WorkspaceManager } from '../workspace-manager.ts';
import { accountOfFolder } from './account-of-folder.ts';
import { createHookInstaller, type HookInstaller } from './hook-installer.ts';
import { readClaudePresence } from './claude-presence.ts';
import { claudeVersionOnPath, isAlive, later, modifiedAt } from './machine.ts';
import { readPermissionAnswer } from './permission-answer.ts';
import { OLDEST_CLAUDE_VERSION } from './observation-hooks.ts';
import {
  createTerminalWatch,
  type ProcessOfHook,
  receivingOnlyWhileStarted,
  type TerminalWatch,
} from './terminal-watch.ts';

const CONVERSATIONS_FOLDER = 'projects';
const SETTINGS_FILE = 'settings.json';

export type HookAnswerer = (raw: unknown, process: ProcessOfHook) => object | null;

export interface HookAnswers {
  answer: HookAnswerer;
  answerWith: (answerer: HookAnswerer) => () => void;
}

export interface ObservationServices {
  terminals: TerminalWatch;
  hooks: HookInstaller;
  holdsHookSecret: (candidate: string | undefined) => boolean;
  answers: HookAnswers;
}

function createHookAnswers(): HookAnswers {
  let current: HookAnswerer | null = null;
  return {
    answer: (raw, process) => current?.(raw, process) ?? null,
    answerWith: (answerer) => {
      current = answerer;
      return () => {
        if (current === answerer) current = null;
      };
    },
  };
}

export interface ObservationServicesOptions {
  config: DaemonConfig;
  manager: WorkspaceManager;
  now: () => Date;
}

function watchTerminals({ config, manager, now }: ObservationServicesOptions): TerminalWatch {
  return createTerminalWatch({
    projects: () => manager.knownProjects(),
    known: () => manager.snapshot().terminals,
    record: (session) => {
      manager.recordTerminal(session);
    },
    forget: (terminalId) => {
      manager.forgetTerminal(terminalId);
    },
    call: (session) => {
      manager.callForTerminal(session.projectId ?? null, session.directory);
    },
    turnEnded: (session) => {
      manager.readUsageAfterTurn(session.accountId ?? null);
    },
    accountOf: (configDirectory) =>
      accountOfFolder(configDirectory, {
        primaryConfigDirectory: config.claudeConfigDirectory,
        accounts: Object.values(manager.snapshot().accounts),
      }),
    isAlive,
    modifiedAt,
    transcriptsRoot: join(config.claudeConfigDirectory, CONVERSATIONS_FOLDER),
    now,
    later,
    presenceOf: (place) =>
      readClaudePresence({
        ...place,
        configDirectory: place.configDirectory ?? config.claudeConfigDirectory,
      }),
    answerOf: readPermissionAnswer,
  });
}

export function createObservationServices(
  options: ObservationServicesOptions,
): ObservationServices {
  const { config, now } = options;
  const hookSecret = loadOrCreateHookSecret(config.dataDirectory);
  const terminals = receivingOnlyWhileStarted(watchTerminals(options));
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
    answers: createHookAnswers(),
  };
}
