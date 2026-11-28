import { existsSync, readFileSync } from 'node:fs';
import { basename, join, relative, isAbsolute } from 'node:path';
import { ASSISTANT_TOOLS_SECRET_FILE, HOOK_SECRET_FILE, TOKEN_FILE } from '@crowd-control/protocol';
import type { SecretMask } from './secret-mask.ts';

export interface SecretFileRule {
  name: string;
  matches: RegExp;
}

export const SECRET_FILE_RULES: readonly SecretFileRule[] = [
  { name: 'env file', matches: /^\.env$/u },
  { name: 'env variant', matches: /^\.env\.(?!example$|sample$|template$|dist$)[^/]+$/u },
  {
    name: 'key or certificate',
    matches: /\.(?:pem|key|p12|pfx|jks|keystore|crt|cer|der|ppk|kdbx|gpg|asc)$/iu,
  },
  { name: 'ssh key', matches: /^id_(?:rsa|dsa|ecdsa|ed25519)$/u },
  {
    name: 'credentials',
    matches:
      /^(?:credentials|\.netrc|\.npmrc|\.pypirc|\.git-credentials|\.htpasswd|auth\.json)(?:\.json)?$/iu,
  },
  {
    name: 'token or secret data file',
    matches: /^[^/]*(?:token|secret)[^/]*\.(?:json|txt|ya?ml|ini|toml|cfg|conf|properties)$/iu,
  },
  { name: 'token or secret with no extension', matches: /^[^./]*(?:token|secret)[^./]*$/iu },
  { name: 'service account', matches: /^service[-_]account.*\.json$/iu },
  { name: 'keycloak realm export', matches: /^realm-[^/]*\.json$/u },
  {
    name: 'the service token',
    matches: new RegExp(
      `^(?:${TOKEN_FILE}|${HOOK_SECRET_FILE}|${ASSISTANT_TOOLS_SECRET_FILE.replace('.', '\\.')})$`,
      'u',
    ),
  },
];

const ENV_LINE = /^\s*(?:export\s+)?([A-Za-z_][\w.]*)\s*=(.*)$/u;
const QUOTED = /^(['"])(.*)\1$/u;

export function isInside(folder: string, path: string): boolean {
  const between = relative(folder, path);
  return between === '' || (!between.startsWith('..') && !isAbsolute(between));
}

export function isSecretFile(path: string, dataDirectory: string | null = null): boolean {
  if (dataDirectory !== null && isInside(dataDirectory, path)) return true;
  const name = basename(path);
  return SECRET_FILE_RULES.some((rule) => rule.matches.test(name));
}

export interface EnvEntry {
  key: string;
  value: string;
}

export function parseEnv(text: string): EnvEntry[] {
  return text.split('\n').flatMap((line) => {
    if (line.trimStart().startsWith('#')) return [];
    const found = ENV_LINE.exec(line);
    if (!found) return [];
    const raw = (found[2] ?? '').trim();
    const value = QUOTED.exec(raw)?.[2] ?? raw;
    return [{ key: found[1] ?? '', value }];
  });
}

export function secretValuesOf(path: string, text: string): string[] {
  const name = basename(path);
  if (name === '.env' || name.startsWith('.env.'))
    return parseEnv(text).map((entry) => entry.value);
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

export function loadProjectEnvironment(
  projectPath: string,
  mask: Pick<SecretMask, 'remember'>,
): Record<string, string> {
  const file = join(projectPath, '.env');
  if (!existsSync(file)) return {};
  const entries = parseEnv(readFileSync(file, 'utf8'));
  mask.remember(entries.map((entry) => entry.value));
  return Object.fromEntries(entries.map((entry) => [entry.key, entry.value]));
}
