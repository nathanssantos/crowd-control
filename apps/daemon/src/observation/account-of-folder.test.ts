import { mkdirSync, mkdtempSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Account, DEFAULT_ACCOUNT } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { accountOfFolder } from './account-of-folder.ts';

function folders() {
  const root = mkdtempSync(join(tmpdir(), 'crowd-control-accounts-'));
  const primary = join(root, 'claude-home');
  const home = join(root, 'accounts', 'home');
  mkdirSync(primary, { recursive: true });
  mkdirSync(home, { recursive: true });
  const accounts: Account[] = [
    DEFAULT_ACCOUNT,
    { ...DEFAULT_ACCOUNT, id: 'home', label: 'Home', configDirectory: home },
  ];
  return { root, primary, home, accounts };
}

describe('the account of the folder claude code runs with', () => {
  it('no folder, or the folder of the machine, is the account of the machine', () => {
    const { primary, accounts } = folders();
    expect(accountOfFolder(null, { primaryConfigDirectory: primary, accounts })).toBe('default');
    expect(accountOfFolder(`${primary}/`, { primaryConfigDirectory: primary, accounts })).toBe(
      'default',
    );
  });

  it('the folder of an account is that account, also through a link', () => {
    const { root, primary, home, accounts } = folders();
    expect(accountOfFolder(home, { primaryConfigDirectory: primary, accounts })).toBe('home');
    const link = join(root, 'link-to-home');
    symlinkSync(home, link);
    expect(accountOfFolder(link, { primaryConfigDirectory: primary, accounts })).toBe('home');
  });

  it('any other folder is no account the service knows', () => {
    const { root, primary, accounts } = folders();
    expect(
      accountOfFolder(join(root, 'elsewhere'), { primaryConfigDirectory: primary, accounts }),
    ).toBeNull();
  });
});
