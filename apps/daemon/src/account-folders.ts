import { existsSync, mkdirSync, rmSync, symlinkSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';

const SHARED_WITH_EVERY_ACCOUNT = [
  'CLAUDE.md',
  'skills',
  'agents',
  'commands',
  'rules',
  'settings.json',
  'plugins',
  'projects',
] as const;

const CONVERSATIONS_FOLDER = 'projects';
const OWNER_ONLY = 0o700;
const REMOVE_RETRIES = 10;
const REMOVE_RETRY_DELAY_MS = 200;

export class NotAnAccountFolder extends Error {}

export interface AccountFolders {
  create: (accountId: string) => string;
  remove: (directory: string) => void;
  loginCommand: (directory: string) => string;
}

export interface AccountFoldersOptions {
  root: string;
  primaryConfigDirectory: string;
}

export function createAccountFolders(options: AccountFoldersOptions): AccountFolders {
  const root = resolve(options.root);
  return {
    create(accountId) {
      const directory = join(root, accountId);
      mkdirSync(directory, { recursive: true, mode: OWNER_ONLY });
      mkdirSync(join(options.primaryConfigDirectory, CONVERSATIONS_FOLDER), { recursive: true });
      for (const entry of SHARED_WITH_EVERY_ACCOUNT) {
        const source = join(options.primaryConfigDirectory, entry);
        const link = join(directory, entry);
        if (existsSync(source) && !existsSync(link)) symlinkSync(source, link);
      }
      return directory;
    },

    remove(directory) {
      const target = resolve(directory);
      if (!target.startsWith(root + sep)) throw new NotAnAccountFolder(directory);
      rmSync(target, {
        recursive: true,
        force: true,
        maxRetries: REMOVE_RETRIES,
        retryDelay: REMOVE_RETRY_DELAY_MS,
      });
    },

    loginCommand(directory) {
      return `CLAUDE_CONFIG_DIR=${shellQuoted(directory)} claude`;
    },
  };
}

function shellQuoted(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

const EMAIL_SHAPED_RUN = /[\w.+-]+(?:@[\w-]+(?:\.[\w-]+)+)?/g;

export function withEmailsMasked(text: string | null): string | null {
  if (text === null) return null;
  return text.replace(EMAIL_SHAPED_RUN, (run) =>
    run.includes('@') ? (maskedEmail(run) ?? '•••') : run,
  );
}

export function maskedEmail(email: string | null): string | null {
  if (!email) return null;
  const at = email.lastIndexOf('@');
  if (at < 1) return null;
  return `${email.slice(0, 1)}•••${email.slice(at)}`;
}
