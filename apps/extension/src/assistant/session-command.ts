import type { WorkspaceState } from '@crowd-control/core';
import { quotedForShell } from '../accounts/shell.ts';

const CLAUDE = 'claude';

export type NewSession =
  { kind: 'ready'; command: string; directory: string; name: string } | { kind: 'unknown_account' };

export function newSessionCommand(
  workspace: WorkspaceState,
  command: { projectId: string; directory: string; request: string; accountId: string },
): NewSession {
  const account = workspace.accounts[command.accountId];
  if (account === undefined) return { kind: 'unknown_account' };
  const configuration =
    account.configDirectory === null
      ? 'env -u CLAUDE_CONFIG_DIR'
      : `CLAUDE_CONFIG_DIR=${quotedForShell(account.configDirectory)}`;
  const project = workspace.projects[command.projectId]?.name ?? 'Claude Code';
  return {
    kind: 'ready',
    command: `${configuration} ${CLAUDE} ${quotedForShell(command.request)}`,
    directory: command.directory,
    name: project,
  };
}
