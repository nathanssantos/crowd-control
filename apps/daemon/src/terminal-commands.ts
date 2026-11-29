import { mkdirSync } from 'node:fs';
import type { WorkspaceState } from '@crowd-control/core';
import type { TerminalPurpose } from '@crowd-control/protocol';
import type { AccountFolders } from './account-folders.ts';
import { NotFound, Refused } from './errors.ts';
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
  assistantConversation?: () => Promise<TerminalCommand>;
  projectConversation?: (
    purpose: Extract<TerminalPurpose, { kind: 'project_conversation' }>,
  ) => TerminalCommand;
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
        command:
          configDirectory === null
            ? LOGIN_PROGRAM
            : options.accountFolders.loginCommand(configDirectory),
        directory: options.loginDirectory,
      };
    }
    if (purpose.kind === 'assistant_conversation') {
      if (!options.assistantConversation) {
        throw new Refused('The assistant conversation cannot open in a terminal here.');
      }
      return options.assistantConversation();
    }
    if (purpose.kind === 'project_conversation') {
      if (!options.projectConversation) {
        throw new Refused('A project conversation cannot open in a terminal here.');
      }
      return options.projectConversation(purpose);
    }
    const directory = options.projectPath(purpose.projectId);
    const command = await options.setup.commandFor(directory, purpose.item);
    if (command === null) {
      throw new Refused(`The setup skill offers no command for "${purpose.item}".`);
    }
    return { command, directory };
  };
}
