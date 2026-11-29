import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createAccountFolders,
  maskedEmail,
  NotAnAccountFolder,
  withEmailsMasked,
} from './account-folders.ts';

function machine(): { root: string; primary: string } {
  const base = mkdtempSync(join(tmpdir(), 'crowd-control-accounts-'));
  const primary = join(base, 'claude');
  mkdirSync(join(primary, 'skills', 'deliver'), { recursive: true });
  writeFileSync(join(primary, 'skills', 'deliver', 'SKILL.md'), '# deliver');
  writeFileSync(join(primary, 'CLAUDE.md'), '# rules of the person');
  writeFileSync(join(primary, 'settings.json'), '{}');
  writeFileSync(join(primary, '.credentials.json'), 'the login of the first account');
  return { root: join(base, 'accounts'), primary };
}

describe('the folder of an account', () => {
  it('sees the skills, the rules, the settings and the conversations of the person', () => {
    const { root, primary } = machine();
    const directory = createAccountFolders({ root, primaryConfigDirectory: primary }).create('a1');
    expect(readFileSync(join(directory, 'skills', 'deliver', 'SKILL.md'), 'utf8')).toBe(
      '# deliver',
    );
    expect(readFileSync(join(directory, 'CLAUDE.md'), 'utf8')).toBe('# rules of the person');
    expect(lstatSync(join(directory, 'settings.json')).isSymbolicLink()).toBe(true);
    expect(lstatSync(join(directory, 'projects')).isSymbolicLink()).toBe(true);
    expect(existsSync(join(primary, 'projects'))).toBe(true);
  });

  it('does not receive the login of another account', () => {
    const { root, primary } = machine();
    const directory = createAccountFolders({ root, primaryConfigDirectory: primary }).create('a1');
    expect(existsSync(join(directory, '.credentials.json'))).toBe(false);
  });

  it('is only for its owner, and creating it twice changes nothing', () => {
    const { root, primary } = machine();
    const folders = createAccountFolders({ root, primaryConfigDirectory: primary });
    const directory = folders.create('a1');
    expect(lstatSync(directory).mode & 0o777).toBe(0o700);
    expect(folders.create('a1')).toBe(directory);
  });

  it('is removed with its own login, and what it shared stays with the person', () => {
    const { root, primary } = machine();
    const folders = createAccountFolders({ root, primaryConfigDirectory: primary });
    const directory = folders.create('a1');
    writeFileSync(join(directory, '.credentials.json'), 'the login of this account');
    folders.remove(directory);
    expect(existsSync(directory)).toBe(false);
    expect(existsSync(join(primary, 'skills', 'deliver', 'SKILL.md'))).toBe(true);
    expect(existsSync(join(primary, 'CLAUDE.md'))).toBe(true);
  });

  it('a folder outside the accounts of the panel is never removed', () => {
    const { root, primary } = machine();
    const folders = createAccountFolders({ root, primaryConfigDirectory: primary });
    expect(() => {
      folders.remove(primary);
    }).toThrow(NotAnAccountFolder);
    expect(() => {
      folders.remove(join(root, '..', 'claude'));
    }).toThrow(NotAnAccountFolder);
    expect(existsSync(join(primary, 'CLAUDE.md'))).toBe(true);
  });

  it('the sign-in is one command of claude code itself, pointed at that folder', () => {
    const folders = createAccountFolders({
      root: '/data/accounts',
      primaryConfigDirectory: '/home/.claude',
    });
    expect(folders.loginCommand('/data/accounts/a1')).toBe(
      "CLAUDE_CONFIG_DIR='/data/accounts/a1' claude",
    );
    expect(folders.loginCommand("/data/it's/a1")).toBe(
      "CLAUDE_CONFIG_DIR='/data/it'\\''s/a1' claude",
    );
  });
});

describe('the e-mail of an account on screen', () => {
  it('keeps the first letter and the domain', () => {
    expect(maskedEmail('person@company.test')).toBe('p•••@company.test');
  });

  it('is nothing when there is no usable address', () => {
    expect(maskedEmail(null)).toBeNull();
    expect(maskedEmail('@nowhere')).toBeNull();
    expect(maskedEmail('no-at-sign')).toBeNull();
  });
});

describe('an e-mail inside another text of the account', () => {
  it('the organization of a personal account is named after the e-mail, and it is masked there too', () => {
    expect(withEmailsMasked("person.name@company.test's Organization")).toBe(
      "p•••@company.test's Organization",
    );
  });

  it('a name without an e-mail stays as it is, and no name stays no name', () => {
    expect(withEmailsMasked('Shop Ltd.')).toBe('Shop Ltd.');
    expect(withEmailsMasked(null)).toBeNull();
  });

  it('every e-mail in the text is masked', () => {
    expect(withEmailsMasked('a.b@x.test and c@y.example.org')).toBe(
      'a•••@x.test and c•••@y.example.org',
    );
  });

  it('a long run of word characters with no email is kept as it is, and an email after it is masked', () => {
    const run = 'a'.repeat(50_000);
    expect(withEmailsMasked(`${run} dev@company.test`)).toBe(`${run} d•••@company.test`);
    expect(withEmailsMasked('team@localhost')).toBe('team@localhost');
  });
});
