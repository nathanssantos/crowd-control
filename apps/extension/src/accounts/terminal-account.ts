import { accountForProject, type WorkspaceState } from '@crowd-control/core';
import { accountName } from '../views/usage.ts';

type AccountState = Pick<WorkspaceState, 'accounts' | 'accountOrder' | 'limits' | 'settings'>;

export const CONFIG_FOLDER_VARIABLE = 'CLAUDE_CONFIG_DIR';

export type TerminalEnvironment =
  | { kind: 'set'; folder: string; accountName: string }
  | { kind: 'remove'; accountName: string }
  | { kind: 'keep' };

export function terminalEnvironmentFor(options: {
  workspace: AccountState;
  projectId: string | null;
  now: Date;
}): TerminalEnvironment {
  const { workspace, projectId, now } = options;
  const account = accountForProject(workspace, { projectId, now });
  if (!account) return { kind: 'keep' };
  const name = accountName(account);
  return account.configDirectory === null
    ? { kind: 'remove', accountName: name }
    : { kind: 'set', folder: account.configDirectory, accountName: name };
}

export function environmentDescription(environment: TerminalEnvironment): string | null {
  if (environment.kind === 'keep') return null;
  return `Terminais novos entram na conta do Claude: ${environment.accountName}.`;
}
