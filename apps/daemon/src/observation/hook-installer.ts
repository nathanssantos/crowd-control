import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import type { ObservationState, ObservationStatus } from '@crowd-control/protocol';
import { z } from 'zod';
import {
  curlConfig,
  type CurlDelivery,
  isObservationCommand,
  observationGroups,
  observationHooks,
  OLDEST_CLAUDE_VERSION,
} from './observation-hooks.ts';

const OWNER_ONLY_DIRECTORY = 0o700;
const OWNER_ONLY_FILE = 0o600;
const PERMISSION_BITS = 0o777;
const DEFAULT_INDENT = 2;
const ABSENT = 'absent';
const BACKUP_PREFIX = 'settings-';
const BACKUP_SUFFIX = '.json';

export class ObservationRefused extends Error {}

export interface HookInstallerOptions {
  settingsFile: string;
  dataDirectory: string;
  delivery: CurlDelivery;
  now: () => Date;
  claudeVersion: () => Promise<string | null>;
  lastEventAt: () => string | null;
}

export interface HookInstaller {
  status: () => Promise<ObservationStatus>;
  install: (fingerprint: string) => Promise<ObservationStatus>;
  uninstall: (fingerprint: string) => Promise<ObservationStatus>;
  refreshDelivery: () => void;
}

const recordSchema = z.record(z.string(), z.unknown());
const groupSchema = z.looseObject({ hooks: z.array(z.looseObject({})).optional() });
const hooksSchema = z.record(z.string(), z.array(groupSchema));
const installedSchema = z.object({
  writtenFingerprint: z.string(),
  backup: z.string().nullable(),
});

type Settings = Record<string, unknown>;
type Hooks = z.infer<typeof hooksSchema>;

interface CurrentFile {
  path: string;
  text: string | null;
  fingerprint: string;
  settings: Settings | null;
  hooks: Hooks | null;
}

function fingerprintOf(text: string | null): string {
  return text === null ? ABSENT : createHash('sha256').update(text).digest('hex');
}

function indentOf(text: string | null): number | string {
  const indented = text === null ? null : /\n([ \t]+)\S/.exec(text);
  return indented?.[1] ?? DEFAULT_INDENT;
}

function written(settings: Settings, like: string | null): string {
  const trailing = like === null || like.endsWith('\n') ? '\n' : '';
  return JSON.stringify(settings, null, indentOf(like)) + trailing;
}

export function isOlderVersion(version: string, oldest: string): boolean {
  const parts = (value: string) => value.split('.').map(Number);
  const [a, b] = [parts(version), parts(oldest)];
  for (let index = 0; index < b.length; index += 1) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference !== 0) return difference < 0;
  }
  return false;
}

interface Installer {
  options: HookInstallerOptions;
  backupDirectory: string;
  secretFile: string;
  installedFile: string;
}

type Group = Hooks[string][number];
type Entry = Record<string, unknown>;

function settingsPath({ settingsFile }: HookInstallerOptions): string {
  return existsSync(settingsFile) ? realpathSync(settingsFile) : settingsFile;
}

function readSettings(options: HookInstallerOptions): CurrentFile {
  const path = settingsPath(options);
  const text = existsSync(path) ? readFileSync(path, 'utf8') : null;
  const fingerprint = fingerprintOf(text);
  if (text === null || text.trim() === '') {
    return { path, text, fingerprint, settings: {}, hooks: {} };
  }
  try {
    const settings = recordSchema.parse(JSON.parse(text));
    const hooks = hooksSchema.parse(settings.hooks ?? {});
    return { path, text, fingerprint, settings, hooks };
  } catch {
    return { path, text, fingerprint, settings: null, hooks: null };
  }
}

function groupWithoutOurs(secretFile: string, group: Group): Group[] {
  const entries = group.hooks ?? [];
  const others = entries.filter((entry) => !isObservationCommand(entry.command, secretFile));
  if (others.length === entries.length) return [group];
  return others.length === 0 ? [] : [{ ...group, hooks: others }];
}

function withoutOurs(secretFile: string, hooks: Hooks): Hooks {
  const kept: Hooks = {};
  for (const [event, groups] of Object.entries(hooks)) {
    const remaining = groups.flatMap((group) => groupWithoutOurs(secretFile, group));
    if (remaining.length > 0 || groups.length === 0) kept[event] = remaining;
  }
  return kept;
}

function withOurs(secretFile: string, hooks: Hooks): Hooks {
  const next = withoutOurs(secretFile, hooks);
  for (const [event, group] of observationGroups(secretFile)) {
    next[event] = [
      ...(next[event] ?? []),
      { ...group, hooks: group.hooks.map((entry) => ({ ...entry })) },
    ];
  }
  return next;
}

function withHooks(settings: Settings, hooks: Hooks): Settings {
  const { hooks: before, ...rest } = settings;
  if (Object.keys(hooks).length === 0) return before === undefined ? settings : rest;
  return { ...settings, hooks };
}

function countOf(hooks: Hooks, wanted: (entry: Entry) => boolean): number {
  return Object.values(hooks)
    .flat()
    .flatMap((group) => group.hooks ?? [])
    .filter(wanted).length;
}

function entryKey(event: string, { group, entry }: { group: object; entry: Entry }): string {
  return JSON.stringify([
    event,
    group,
    Object.entries(entry).sort(([a], [b]) => a.localeCompare(b)),
  ]);
}

function oursIn(secretFile: string, hooks: Hooks): string[] {
  return Object.entries(hooks)
    .flatMap(([event, groups]) =>
      groups.flatMap(({ hooks: entries, ...group }) =>
        (entries ?? [])
          .filter((entry) => isObservationCommand(entry.command, secretFile))
          .map((entry) => entryKey(event, { group, entry })),
      ),
    )
    .sort();
}

function stateOf(secretFile: string, file: CurrentFile): ObservationState {
  if (!file.hooks) return 'unreadable';
  const found = oursIn(secretFile, file.hooks);
  if (found.length === 0) return 'not_installed';
  const wanted = oursIn(secretFile, withOurs(secretFile, {}));
  const inPlace = existsSync(secretFile) && found.join('\n') === wanted.join('\n');
  return inPlace ? 'installed' : 'outdated';
}

function backups(backupDirectory: string): string[] {
  if (!existsSync(backupDirectory)) return [];
  return readdirSync(backupDirectory)
    .filter((name) => name.startsWith(BACKUP_PREFIX) && name.endsWith(BACKUP_SUFFIX))
    .sort();
}

function addedHooks(secretFile: string): string {
  return JSON.stringify(
    {
      hooks: Object.fromEntries(
        observationGroups(secretFile).map(([event, group]) => [event, [group]]),
      ),
    },
    null,
    DEFAULT_INDENT,
  );
}

function rewritesLayout(file: CurrentFile): boolean {
  return (
    file.text !== null &&
    file.settings !== null &&
    file.text.trim() !== '' &&
    written(file.settings, file.text) !== file.text
  );
}

async function statusOf(installer: Installer): Promise<ObservationStatus> {
  const { options, secretFile, backupDirectory } = installer;
  const file = readSettings(options);
  const claudeVersion = await options.claudeVersion();
  const lastBackup = backups(backupDirectory).at(-1);
  return {
    state: stateOf(secretFile, file),
    settingsFile: file.path,
    settingsFileExists: file.text !== null,
    fingerprint: file.fingerprint,
    hooks: observationHooks(secretFile),
    adds: addedHooks(secretFile),
    otherHooks: file.hooks
      ? countOf(file.hooks, (entry) => !isObservationCommand(entry.command, secretFile))
      : 0,
    rewritesLayout: rewritesLayout(file),
    secretFile,
    backupDirectory,
    hooksDisabled: file.settings?.disableAllHooks === true,
    claudeVersion,
    oldestClaudeVersion: OLDEST_CLAUDE_VERSION,
    claudeVersionSupported:
      claudeVersion === null ? null : !isOlderVersion(claudeVersion, OLDEST_CLAUDE_VERSION),
    lastBackup: lastBackup === undefined ? null : join(backupDirectory, lastBackup),
    lastEventAt: options.lastEventAt(),
  };
}

function ownFile(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: OWNER_ONLY_DIRECTORY });
  writeFileSync(path, text, { mode: OWNER_ONLY_FILE });
  chmodSync(path, OWNER_ONLY_FILE);
}

function writeDelivery({ options, secretFile }: Installer): void {
  ownFile(secretFile, curlConfig(options.delivery));
}

function keepBackup({ options, backupDirectory }: Installer, file: CurrentFile): string | null {
  if (file.text === null) return null;
  const stamp = options.now().toISOString().replace(/[:.]/g, '-');
  const path = join(backupDirectory, `${BACKUP_PREFIX}${stamp}${BACKUP_SUFFIX}`);
  ownFile(path, file.text);
  return path;
}

function replaceSettings(file: CurrentFile, text: string): void {
  mkdirSync(dirname(file.path), { recursive: true });
  const mode = file.text === null ? OWNER_ONLY_FILE : statSync(file.path).mode & PERMISSION_BITS;
  const beside = `${file.path}.crowd-control-${String(process.pid)}`;
  writeFileSync(beside, text, { mode });
  chmodSync(beside, mode);
  renameSync(beside, file.path);
}

function readToChange(
  options: HookInstallerOptions,
  fingerprint: string,
): CurrentFile & { settings: Settings; hooks: Hooks } {
  const file = readSettings(options);
  if (file.fingerprint !== fingerprint) {
    throw new ObservationRefused('the settings file changed since it was shown');
  }
  const { settings, hooks } = file;
  if (!settings || !hooks) {
    throw new ObservationRefused('the settings file is not in the expected format');
  }
  return { ...file, settings, hooks };
}

function installedRecord(installedFile: string): z.infer<typeof installedSchema> | null {
  if (!existsSync(installedFile)) return null;
  try {
    return installedSchema.parse(JSON.parse(readFileSync(installedFile, 'utf8')));
  } catch {
    return null;
  }
}

async function install(installer: Installer, fingerprint: string): Promise<ObservationStatus> {
  const { options, secretFile, installedFile } = installer;
  const version = await options.claudeVersion();
  if (version !== null && isOlderVersion(version, OLDEST_CLAUDE_VERSION)) {
    throw new ObservationRefused(
      `Claude Code ${version} is older than ${OLDEST_CLAUDE_VERSION} and may not read these hooks`,
    );
  }
  const file = readToChange(options, fingerprint);
  if (stateOf(secretFile, file) === 'installed') return statusOf(installer);
  const text = written(withHooks(file.settings, withOurs(secretFile, file.hooks)), file.text);
  const firstInstall = stateOf(secretFile, file) === 'not_installed';
  const earlier = installedRecord(installedFile);
  const backup = keepBackup(installer, file);
  writeDelivery(installer);
  replaceSettings(file, text);
  ownFile(
    installedFile,
    JSON.stringify({
      writtenFingerprint: fingerprintOf(text),
      backup: firstInstall ? backup : (earlier?.backup ?? backup),
    }),
  );
  return statusOf(installer);
}

async function uninstall(installer: Installer, fingerprint: string): Promise<ObservationStatus> {
  const { options, secretFile, installedFile } = installer;
  const file = readToChange(options, fingerprint);
  if (stateOf(secretFile, file) === 'not_installed') return statusOf(installer);
  const record = installedRecord(installedFile);
  const untouched = record?.writtenFingerprint === file.fingerprint;
  const original =
    untouched && record.backup !== null && existsSync(record.backup)
      ? readFileSync(record.backup, 'utf8')
      : null;
  keepBackup(installer, file);
  if (original !== null) {
    replaceSettings(file, original);
  } else if (untouched && record.backup === null) {
    rmSync(file.path);
  } else {
    replaceSettings(
      file,
      written(withHooks(file.settings, withoutOurs(secretFile, file.hooks)), file.text),
    );
  }
  rmSync(secretFile, { force: true });
  rmSync(installedFile, { force: true });
  return statusOf(installer);
}

export function createHookInstaller(options: HookInstallerOptions): HookInstaller {
  const hooksDirectory = join(options.dataDirectory, 'hooks');
  const installer: Installer = {
    options,
    backupDirectory: join(hooksDirectory, 'backups'),
    secretFile: join(hooksDirectory, 'observation.curl'),
    installedFile: join(hooksDirectory, 'installed.json'),
  };
  return {
    status: () => statusOf(installer),
    install: (fingerprint) => install(installer, fingerprint),
    uninstall: (fingerprint) => uninstall(installer, fingerprint),
    refreshDelivery: () => {
      if (existsSync(installer.secretFile)) writeDelivery(installer);
    },
  };
}
