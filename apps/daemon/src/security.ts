import { randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { TOKEN_FILE } from '@crowd-control/protocol';
import { LOOPBACK_HOST } from './config.ts';

const TOKEN_BYTES = 32;
const OWNER_ONLY_DIRECTORY = 0o700;
const OWNER_ONLY_FILE = 0o600;
const SAFE_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);

export interface AccessPolicy {
  token: string;
  isKnownHost(host: string | undefined): boolean;
  isTrustedOrigin(origin: string | undefined): boolean;
  holdsToken(candidate: string | undefined): boolean;
  needsOrigin(method: string, isSocketUpgrade: boolean): boolean;
}

const PANEL_TOKEN_FILE = TOKEN_FILE;
const HOOK_SECRET_FILE = 'hook-secret';

export function loadOrCreateToken(dataDirectory: string): string {
  return loadOrCreateSecret(dataDirectory, PANEL_TOKEN_FILE);
}

export function loadOrCreateHookSecret(dataDirectory: string): string {
  return loadOrCreateSecret(dataDirectory, HOOK_SECRET_FILE);
}

export function holdsSecret(secret: string): (candidate: string | undefined) => boolean {
  const expected = Buffer.from(secret);
  return (candidate) => {
    if (candidate === undefined) return false;
    const given = Buffer.from(candidate);
    return given.length === expected.length && timingSafeEqual(given, expected);
  };
}

function loadOrCreateSecret(dataDirectory: string, name: string): string {
  mkdirSync(dataDirectory, { recursive: true, mode: OWNER_ONLY_DIRECTORY });
  chmodSync(dataDirectory, OWNER_ONLY_DIRECTORY);
  const file = join(dataDirectory, name);
  if (existsSync(file)) {
    const stored = readFileSync(file, 'utf8').trim();
    if (stored.length >= TOKEN_BYTES) return stored;
  }
  const token = randomBytes(TOKEN_BYTES).toString('base64url');
  writeFileSync(file, `${token}\n`, { mode: OWNER_ONLY_FILE });
  chmodSync(file, OWNER_ONLY_FILE);
  return token;
}

export function createAccessPolicy(
  token: string,
  port: number,
  developmentOrigins: string[],
): AccessPolicy {
  const ownOrigins = [`http://${LOOPBACK_HOST}:${port}`, `http://localhost:${port}`];
  const origins = new Set([...ownOrigins, ...developmentOrigins]);
  const hosts = new Set([...origins].map((origin) => new URL(origin).host));

  return {
    token,
    isKnownHost: (host) => host !== undefined && hosts.has(host),
    isTrustedOrigin: (origin) => origin !== undefined && origins.has(origin),
    holdsToken: holdsSecret(token),
    needsOrigin: (method, isSocketUpgrade) => isSocketUpgrade || !SAFE_METHODS.has(method),
  };
}
