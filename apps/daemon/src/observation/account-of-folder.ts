import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { type Account, DEFAULT_ACCOUNT_ID } from '@crowd-control/protocol';

function realOf(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

export function accountOfFolder(
  configDirectory: string | null,
  {
    primaryConfigDirectory,
    accounts,
  }: { primaryConfigDirectory: string; accounts: readonly Account[] },
): string | null {
  if (configDirectory === null) return DEFAULT_ACCOUNT_ID;
  const folder = realOf(configDirectory);
  if (folder === realOf(primaryConfigDirectory)) return DEFAULT_ACCOUNT_ID;
  return (
    accounts.find(
      (account) => account.configDirectory !== null && realOf(account.configDirectory) === folder,
    )?.id ?? null
  );
}
