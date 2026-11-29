import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isSecretFile, loadProjectEnvironment, parseEnv, secretValuesOf } from './secret-files.ts';
import { createSecretMask, entropyBits, isMaskable, SECRET_MASK } from './secret-mask.ts';

describe('secret files', () => {
  it.each([
    '.env',
    '.env.local',
    '.env.production',
    'server.pem',
    'tls.key',
    'store.p12',
    'id_ed25519',
    'credentials.json',
    '.npmrc',
    '.git-credentials',
    'api-token.txt',
    'client_secret.json',
    'service-account-prod.json',
    'realm-acme-dev.json',
    'token',
    'hook-secret',
    'assistant-tools.secret',
  ])('%s is a secret file', (name) => {
    expect(isSecretFile(`/repos/shop/${name}`)).toBe(true);
  });

  it.each([
    '.env.example',
    '.env.sample',
    '.env.template',
    'README.md',
    'package.json',
    'id_ed25519.pub.txt',
    'keys.ts',
    'useToken.ts',
    'tokenizer.ts',
    'secrets.md',
  ])('%s is not a secret file', (name) => {
    expect(isSecretFile(`/repos/shop/${name}`)).toBe(false);
  });

  it('anything inside the service data folder is secret', () => {
    const places = { dataDirectory: '/home/me/.crowd-control' };
    expect(isSecretFile('/home/me/.crowd-control/crowd-control.sqlite', places)).toBe(true);
    expect(isSecretFile('/repos/shop/notes.md', places)).toBe(false);
  });

  it.each([
    '.ssh/config',
    '.ssh',
    '.aws/config',
    '.gnupg/pubring.kbx',
    '.config/gh/hosts.yml',
    '.kube/config',
    '.docker/config.json',
    '.claude/settings.json',
    '.claude/.credentials.json',
    '.claude-work/settings.json',
    '.claude-personal/projects/x/notes.md',
    'Library/Keychains/login.keychain-db',
    'Library/Cookies/Cookies.binarycookies',
    'Library/Safari/History.db',
    'Library/Application Support/Google/Chrome/Default/Login Data',
    'Library/Application Support/Chromium/Default/Preferences',
    'Library/Application Support/Microsoft Edge/Default/Preferences',
    'Library/Application Support/BraveSoftware/Brave-Browser/Default/Preferences',
    'Library/Application Support/Firefox/Profiles/a.default/logins.json',
    'Library/Application Support/com.apple.Safari/Bookmarks.plist',
    '.zsh_history',
    '.bash_history',
    '.pgpass',
    '.my.cnf',
  ])('~/%s is secret', (path) => {
    expect(isSecretFile(`/Users/case/${path}`, { homeDirectory: '/Users/case' })).toBe(true);
  });

  it.each([
    '.config/nvim/init.lua',
    '.claudeignore',
    'Library/Application Support/Code/User/settings.json',
    'Documents/notes.md',
    'dev/shop/.ssh-notes.md',
  ])('~/%s is not secret', (path) => {
    expect(isSecretFile(`/Users/case/${path}`, { homeDirectory: '/Users/case' })).toBe(false);
  });

  it('a credential folder of the home is secret only in the home', () => {
    expect(isSecretFile('/repos/shop/.ssh/config', { homeDirectory: '/Users/case' })).toBe(false);
    expect(isSecretFile('/repos/shop/.zsh_history', { homeDirectory: '/Users/case' })).toBe(false);
  });

  it('reads env lines with export, quotes and comments', () => {
    expect(
      parseEnv(
        '# comment\nexport DB_URL="postgres://u:p@h/db"\nTOKEN=\'abc\'\nPORT=8080\nnot a line\n',
      ),
    ).toEqual([
      { key: 'DB_URL', value: 'postgres://u:p@h/db' },
      { key: 'TOKEN', value: 'abc' },
      { key: 'PORT', value: '8080' },
    ]);
  });

  it('the values of an env file are its values; of another secret file, its lines', () => {
    expect(secretValuesOf('/p/.env.local', 'A=1\nB=2')).toEqual(['1', '2']);
    expect(secretValuesOf('/p/tls.key', '-----BEGIN-----\n\nabc\n')).toEqual([
      '-----BEGIN-----',
      'abc',
    ]);
  });

  it('a project command gets the env values in its environment, and the mask learns them', () => {
    const project = mkdtempSync(join(tmpdir(), 'crowd-control-env-'));
    writeFileSync(join(project, '.env'), 'API_KEY=sk-live-9f8a7b6c5d4e\nPORT=8080\n');
    const mask = createSecretMask();
    expect(loadProjectEnvironment(project, mask)).toEqual({
      API_KEY: 'sk-live-9f8a7b6c5d4e',
      PORT: '8080',
    });
    expect(mask.mask('a chave é sk-live-9f8a7b6c5d4e na porta 8080')).toBe(
      `a chave é ${SECRET_MASK} na porta 8080`,
    );
    expect(loadProjectEnvironment(mkdtempSync(join(tmpdir(), 'crowd-control-env-')), mask)).toEqual(
      {},
    );
  });
});

describe('the mask', () => {
  it('a value the person types into a sensitive field is hidden even when it looks plain', () => {
    const mask = createSecretMask();
    mask.protect(['abcd', '1234', 'abc', '  ']);
    expect(mask.mask('senha abcd, código 1234, abc')).toBe(
      `senha ${SECRET_MASK}, código ${SECRET_MASK}, abc`,
    );
  });

  it('a value the service handed over is replaced everywhere it appears', () => {
    const mask = createSecretMask();
    mask.remember(['Zq8!vR2#kT9w', 'postgres://app:S3cr3t-pw@db:5432/app']);
    expect(mask.mask('senha Zq8!vR2#kT9w, de novo Zq8!vR2#kT9w')).toBe(
      `senha ${SECRET_MASK}, de novo ${SECRET_MASK}`,
    );
    expect(mask.maskDeep({ caption: ['url postgres://app:S3cr3t-pw@db:5432/app'], n: 3 })).toEqual({
      caption: [`url ${SECRET_MASK}`],
      n: 3,
    });
    expect(mask.size()).toBe(2);
  });

  it.each([
    '8080',
    'true',
    'localhost',
    'postgres',
    'development',
    '2026-11-28',
    '10.0.0.1',
    'abcabcab',
    'sim',
    'Zq8!v',
    'aaaa1111',
    '1029384756',
  ])('a short or plain value like %s is not masked, so the output stays readable', (value) => {
    expect(isMaskable(value)).toBe(false);
    const mask = createSecretMask();
    mask.remember([value]);
    expect(mask.mask(`o valor ${value} aparece`)).toBe(`o valor ${value} aparece`);
  });

  it('a long passphrase of letters only is masked', () => {
    expect(isMaskable('correcthorsebatterystaple')).toBe(true);
  });

  it('measures entropy in bits per character', () => {
    expect(entropyBits('aaaa')).toBe(0);
    expect(entropyBits('abcd')).toBe(2);
  });
});
