import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  type DecideSetupNoteBody,
  type DomainEvent,
  MAX_SECRET_LENGTH,
  type SaveSetupIdentityBody,
  type SaveSetupKeyBody,
  SETUP_KEY_NAME,
  type SetupDetailsResponse,
  type SetupFile,
  type SetupNote,
} from '@crowd-control/protocol';
import { z } from 'zod';
import {
  ignoredFile,
  textOf,
  withKey,
  writeOwnerOnlyFile,
  writeTextFile,
} from './private-files.ts';
import { NotFound, Refused } from './session-manager.ts';
import type { DescribedSetup, NoteConflict, SetupBridge } from './setup-bridge.ts';

const PROJECT_NOTES = 'CLAUDE.local.md';
const MOVED_NOTES = join('.claude', 'notas', 'pessoal.md');
const NOTE_TEXT_LIMIT = 200;
const GIT_TIMEOUT_MS = 1000 * 15; // 15 s
const CONTROL_CHARACTER = /\p{Cc}/u;

const overlaySchema = z.record(z.string(), z.unknown());

export interface ProjectPlace {
  id: string;
  path: string;
}

export interface SetupDesk {
  read: (projectPath: string) => Promise<SetupDetailsResponse>;
  saveKey: (project: ProjectPlace, name: string, body: SaveSetupKeyBody) => Promise<void>;
  saveIdentity: (project: ProjectPlace, body: SaveSetupIdentityBody) => Promise<void>;
  decideNote: (project: ProjectPlace, body: DecideSetupNoteBody) => Promise<void>;
}

export interface SetupDeskOptions {
  bridge: SetupBridge;
  record: (event: DomainEvent) => void;
  gitEmail?: (directory: string) => Promise<string | null>;
}

export function createSetupDesk(options: SetupDeskOptions): SetupDesk {
  const gitEmail = options.gitEmail ?? configuredGitEmail;

  async function described(projectPath: string): Promise<DescribedSetup> {
    const found = await options.bridge.describe(projectPath);
    if (!found) throw new NotFound('this project has no setup skill, or no adapter');
    return found;
  }

  async function writable(projectPath: string, path: string): Promise<SetupFile> {
    const file = await ignoredFile(projectPath, path);
    if (file.refusal !== null) throw new Refused(REFUSALS[file.refusal]);
    return file;
  }

  async function secretFor(
    projectPath: string,
    name: string,
    body: SaveSetupKeyBody,
  ): Promise<string> {
    const value = 'value' in body ? body.value : await options.bridge.defaultOf(projectPath, name);
    if (value === null) throw new Refused('The project has no default for this key.');
    const trimmed = value.trim();
    if (trimmed === '' || trimmed.length > MAX_SECRET_LENGTH || CONTROL_CHARACTER.test(trimmed)) {
      throw new Refused('The value has to be one line of text.');
    }
    return trimmed;
  }

  return {
    async read(projectPath) {
      const found = await options.bridge.describe(projectPath);
      if (!found) return { available: false, details: null };
      const [keysFile, identityFile, conflicts, email] = await Promise.all([
        ignoredFile(projectPath, found.keys.file),
        ignoredFile(projectPath, found.identity.file),
        options.bridge.noteConflicts(projectPath),
        gitEmail(projectPath),
      ]);
      return {
        available: true,
        details: {
          keys: { file: keysFile, list: found.keys.list },
          identity: {
            ...found.identity,
            file: identityFile,
            suggestedEmails: email === null || found.identity.emails.includes(email) ? [] : [email],
          },
          notes: conflicts.map((conflict) => noteOf(projectPath, conflict)),
        },
      };
    },

    async saveKey(project, name, body) {
      const found = await described(project.path);
      const asked = found.keys.list.some((key) => key.name === name);
      if (!asked || !SETUP_KEY_NAME.test(name)) throw new NotFound('a key this project asks for');
      const value = await secretFor(project.path, name, body);
      const { path } = await writable(project.path, found.keys.file);
      writeOwnerOnlyFile(path, withKey(textOf(path), name, value));
      options.record({
        type: 'setup.saved',
        payload: { projectId: project.id, what: 'key', name, file: path },
      });
    },

    async saveIdentity(project, body) {
      const { identity } = await described(project.path);
      const { path } = await writable(project.path, identity.file);
      const overlay = overlayIn(path);
      const me = overlaySchema.safeParse(overlay.me);
      const named =
        identity.provider === null || body.login === null || body.login === ''
          ? {}
          : { me: { ...(me.success ? me.data : {}), [identity.provider]: body.login } };
      const merged = { ...overlay, ...named, my_emails: [...new Set(body.emails)] };
      writeTextFile(path, `${JSON.stringify(merged, null, 2)}\n`);
      options.record({
        type: 'setup.saved',
        payload: { projectId: project.id, what: 'identity', name: 'me', file: path },
      });
    },

    async decideNote(project, body) {
      const file = join(project.path, PROJECT_NOTES);
      const lines = textOf(file).split('\n');
      const line = lines[body.line - 1];
      if (line?.trim().slice(0, NOTE_TEXT_LIMIT) !== body.text) {
        throw new Refused('The notes changed since they were read. Read them again.');
      }
      await writable(project.path, file);
      if (body.decision === 'move') {
        const { path } = await writable(project.path, join(project.path, MOVED_NOTES));
        const before = textOf(path);
        const joint = before === '' || before.endsWith('\n') ? '' : '\n';
        writeTextFile(path, `${before}${joint}${line}\n`);
      }
      lines.splice(body.line - 1, 1);
      writeTextFile(file, lines.join('\n'));
      options.record({
        type: 'setup.saved',
        payload: {
          projectId: project.id,
          what: 'note',
          name: `${body.decision}:${String(body.line)}`,
          file,
        },
      });
    },
  };
}

const REFUSALS = {
  not_ignored: 'Git does not ignore this file, so what is written there could reach a commit.',
  outside_project: 'This file is outside the project folder.',
  not_a_repository:
    'The project folder is not a git repository, so nothing says the file is private.',
} as const;

function overlayIn(path: string): Record<string, unknown> {
  const text = textOf(path);
  if (text.trim() === '') return {};
  try {
    return overlaySchema.parse(JSON.parse(text));
  } catch {
    throw new Refused('The machine configuration of the project is not valid JSON. Fix it first.');
  }
}

function noteOf(projectPath: string, conflict: NoteConflict): SetupNote {
  const { team_rule: teamRule, ...note } = conflict;
  return {
    ...note,
    teamRule,
    editable: resolve(conflict.file) === join(resolve(projectPath), PROJECT_NOTES),
  };
}

function configuredGitEmail(directory: string): Promise<string | null> {
  if (!existsSync(directory)) return Promise.resolve(null);
  return new Promise((resolveEmail) => {
    execFile(
      'git',
      ['-C', directory, 'config', 'user.email'],
      { timeout: GIT_TIMEOUT_MS, env: { ...process.env, HOME: homedir() } },
      (error, stdout) => {
        const email = stdout.trim();
        resolveEmail(error || email === '' ? null : email);
      },
    );
  });
}
