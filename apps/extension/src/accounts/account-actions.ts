import { basename } from 'node:path';
import type { WorkspaceState } from '@crowd-control/core';
import {
  type Account,
  type AccountSwitching,
  DEFAULT_ACCOUNT_SWITCHING,
} from '@crowd-control/protocol';

export type AccountAction = 'use_first' | 'enable' | 'disable' | 'open_screen';

export interface AccountActionItem {
  action: AccountAction;
  label: string;
}

export function accountActions(
  account: Pick<Account, 'id' | 'enabled'>,
  workspace: Pick<WorkspaceState, 'accountOrder'>,
): AccountActionItem[] {
  const isFirst = workspace.accountOrder[0] === account.id;
  return [
    ...(isFirst ? [] : [{ action: 'use_first' as const, label: 'Usar primeiro' }]),
    account.enabled
      ? { action: 'disable' as const, label: 'Desligar' }
      : { action: 'enable' as const, label: 'Ligar' },
    { action: 'open_screen', label: 'Abrir a tela de contas' },
  ];
}

export function orderWithFirst(order: readonly string[], accountId: string): string[] {
  return [accountId, ...order.filter((id) => id !== accountId)];
}

export function switchingToggled(settings: WorkspaceState['settings']): AccountSwitching {
  const current = settings.accountSwitching ?? DEFAULT_ACCOUNT_SWITCHING;
  return { ...current, automatic: !current.automatic };
}

export function switchingSentence(settings: WorkspaceState['settings']): string {
  const current = settings.accountSwitching ?? DEFAULT_ACCOUNT_SWITCHING;
  return current.automatic
    ? 'Troca de conta automática ligada.'
    : 'Troca de conta automática desligada.';
}

export interface FolderToRegister {
  path: string;
  name: string;
}

export function foldersToRegister(
  folders: readonly string[],
  projects: WorkspaceState['projects'],
): FolderToRegister[] {
  const known = new Set(Object.values(projects).map((project) => project.path));
  return folders
    .filter((folder) => !known.has(folder))
    .map((folder) => ({ path: folder, name: basename(folder) || folder }));
}
