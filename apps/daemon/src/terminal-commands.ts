import { mkdirSync } from 'node:fs';
import type { WorkspaceState } from '@crowd-control/core';
import type { TerminalPurpose } from '@crowd-control/protocol';
import type { AccountFolders } from './account-folders.ts';
import { NotFound, Refused } from './session-manager.ts';
import type { SetupCheck } from './setup-check.ts';
import type { TerminalCommand } from './terminals.ts';

const OWNER_ONLY = 0o700;
const LOGIN_PROGRAM = 'claude';

export interface TerminalCommandsOptions {
  workspace: () => WorkspaceState;
  projectPath: (projectId: string) => string;
  accountFolders: Pick<AccountFolders, 'loginCommand'>;
  setup: Pick<SetupCheck, 'commandFor'>;
  loginDirectory: string;
}

export function terminalCommands(
  options: TerminalCommandsOptions,
): (purpose: TerminalPurpose) => Promise<TerminalCommand> {
  return async (purpose) => {
    if (purpose.kind === 'account_login') {
      const account = options.workspace().accounts[purpose.accountId];
      if (!account) throw new NotFound(`account ${purpose.accountId}`);
      const { configDirectory } = account;
      mkdirSync(options.loginDirectory, { recursive: true, mode: OWNER_ONLY });
      return {
        shown:
          configDirectory === null
            ? LOGIN_PROGRAM
            : options.accountFolders.loginCommand(configDirectory),
        run: LOGIN_PROGRAM,
        directory: options.loginDirectory,
        environment: loginEnvironment(configDirectory),
      };
    }
    const directory = options.projectPath(purpose.projectId);
    const command = await options.setup.commandFor(directory, purpose.item);
    if (command === null) {
      throw new Refused(`The setup skill offers no command for "${purpose.item}".`);
    }
    return { shown: command, run: command, directory, environment: {} };
  };
}

function loginEnvironment(configDirectory: string | null): Record<string, string> {
  return configDirectory === null ? {} : { CLAUDE_CONFIG_DIR: configDirectory };
}
