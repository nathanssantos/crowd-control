import type { WorkspaceState } from '@crowd-control/core';
import { quotedForShell } from '../accounts/shell.ts';
import { withoutInheritedSession } from '../terminals/inherited-session.ts';

const CLAUDE = 'claude';

export type NewSession =
  { kind: 'ready'; command: string; directory: string; name: string } | { kind: 'unknown_account' };

export function newSessionCommand(
  workspace: WorkspaceState,
  command: {
    projectId: string | null;
    directory: string;
    request: string;
    accountId: string | null;
  },
): NewSession {
  const account = command.accountId === null ? null : workspace.accounts[command.accountId];
  if (account === undefined) return { kind: 'unknown_account' };
  const configDirectory = account?.configDirectory ?? null;
  const configuration =
    configDirectory === null
      ? 'env -u CLAUDE_CONFIG_DIR'
      : `CLAUDE_CONFIG_DIR=${quotedForShell(configDirectory)}`;
  const project =
    command.projectId === null ? undefined : workspace.projects[command.projectId]?.name;
  return {
    kind: 'ready',
    command: withoutInheritedSession(
      `${configuration} ${CLAUDE} -- ${quotedForShell(command.request)}`,
    ),
    directory: command.directory,
    name: project ?? 'Claude Code',
  };
}
