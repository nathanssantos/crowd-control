import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createHookInstaller, isOlderVersion, ObservationRefused } from './hook-installer.ts';
import { OLDEST_CLAUDE_VERSION } from './observation-hooks.ts';
import { counter } from '../testing.ts';

const SECRET = 'the-hook-secret-0123456789';
const PERMISSION_BITS = 0o777;

const PERSON_SETTINGS = {
  model: 'opus',
  env: { PRIVATE_VALUE: 'do-not-show' },
  hooks: {
    Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }],
    PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'check.sh' }] }],
  },
  permissions: { deny: ['Read(.env)'] },
};

function bench(settings?: unknown, options: { version?: string | null; layout?: string } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'crowd-control-hooks-'));
  const settingsFile = join(home, '.claude', 'settings.json');
  const dataDirectory = join(home, '.crowd-control');
  mkdirSync(join(home, '.claude'));
  if (settings !== undefined) {
    writeFileSync(
      settingsFile,
      typeof settings === 'string'
        ? settings
        : `${JSON.stringify(settings, null, options.layout ?? '  ')}\n`,
    );
  }
  const nextTime = counter(Date.UTC(2026, 10, 25, 12, 0, 0), 1000);
  const installer = createHookInstaller({
    settingsFile,
    dataDirectory,
    delivery: {
      address: 'http://127.0.0.1:4317/hooks/observation',
      secretHeader: 'x-crowd-control-hook',
      secret: SECRET,
    },
    now: () => new Date(nextTime()),
    claudeVersion: () =>
      Promise.resolve(options.version === undefined ? OLDEST_CLAUDE_VERSION : options.version),
    lastEventAt: () => null,
  });
  return {
    installer,
    home,
    settingsFile,
    dataDirectory,
    text: () => readFileSync(settingsFile, 'utf8'),
    settings: () => JSON.parse(readFileSync(settingsFile, 'utf8')) as typeof PERSON_SETTINGS,
    secretFile: join(dataDirectory, 'hooks', 'observation.curl'),
    backups: () => readdirSync(join(dataDirectory, 'hooks', 'backups')),
    install: async () => installer.install((await installer.status()).fingerprint),
    uninstall: async () => installer.uninstall((await installer.status()).fingerprint),
  };
}

describe('what the panel shows before it writes anything', () => {
  it('says where it would write and each hook, and writes nothing', async () => {
    const { installer, settingsFile, text, dataDirectory } = bench(PERSON_SETTINGS);
    const before = text();
    const status = await installer.status();
    expect(status).toMatchObject({ state: 'not_installed', settingsFileExists: true });
    expect(status.settingsFile.endsWith(join('.claude', 'settings.json'))).toBe(true);
    expect(status.hooks.map((hook) => hook.event)).toContain('SessionStart');
    expect(status.otherHooks).toBe(2);
    expect(text()).toBe(before);
    expect(existsSync(dataDirectory)).toBe(false);
    expect(existsSync(settingsFile)).toBe(true);
  });

  it('never shows the rest of the settings file, nor the secret', async () => {
    const { installer, install } = bench(PERSON_SETTINGS);
    await install();
    const shown = JSON.stringify(await installer.status());
    expect(shown).not.toContain('do-not-show');
    expect(shown).not.toContain('say done');
    expect(shown).not.toContain(SECRET);
  });

  it('warns that a file in another layout would be rewritten', async () => {
    const compact = bench(JSON.stringify(PERSON_SETTINGS));
    expect((await compact.installer.status()).rewritesLayout).toBe(true);
    const tidy = bench(PERSON_SETTINGS);
    expect((await tidy.installer.status()).rewritesLayout).toBe(false);
  });

  it('says when the person turned every hook off', async () => {
    const { installer } = bench({ disableAllHooks: true });
    expect((await installer.status()).hooksDisabled).toBe(true);
  });
});

describe('installing', () => {
  it('adds the hooks of the panel and keeps every hook and setting of the person', async () => {
    const { install, settings } = bench(PERSON_SETTINGS);
    const status = await install();
    expect(status.state).toBe('installed');
    const written = settings();
    expect(written.model).toBe('opus');
    expect(written.permissions).toEqual(PERSON_SETTINGS.permissions);
    expect(written.hooks.PreToolUse).toEqual(PERSON_SETTINGS.hooks.PreToolUse);
    expect(written.hooks.Stop).toHaveLength(2);
    expect(written.hooks.Stop[0]).toEqual(PERSON_SETTINGS.hooks.Stop[0]);
  });

  it('writes exactly the hooks it showed', async () => {
    const { installer, install, settings } = bench();
    const shown = (await installer.status()).hooks;
    await install();
    const written = Object.entries(
      settings().hooks as unknown as Record<string, { hooks: { command: string }[] }[]>,
    ).flatMap(([event, groups]) =>
      groups.flatMap((group) => group.hooks.map((hook) => ({ event, command: hook.command }))),
    );
    expect(written).toEqual(shown.map(({ event, command }) => ({ event, command })));
  });

  it('in a file that had nothing, writes the text it showed and nothing else', async () => {
    const { installer, install, text } = bench();
    const { adds } = await installer.status();
    await install();
    expect(text()).toBe(`${adds}\n`);
  });

  it('never blocks the terminal for long: every hook runs apart except the goodbye and the two the service answers, and none can fail', async () => {
    const { install, settings } = bench();
    await install();
    const hooks = settings().hooks as unknown as Record<
      string,
      { hooks: { async?: boolean; timeout: number; command: string }[] }[]
    >;
    for (const [event, groups] of Object.entries(hooks)) {
      const entry = groups[0]!.hooks[0]!;
      const waits = ['SessionEnd', 'SessionStart', 'UserPromptSubmit'].includes(event);
      expect(entry.async === true).toBe(!waits);
      expect(entry.timeout).toBeLessThanOrEqual(waits ? 3 : 5);
      expect(entry.command.endsWith('; true')).toBe(true);
    }
  });

  it('keeps the secret out of the settings file, in a file only the owner reads', async () => {
    const { install, text, secretFile } = bench(PERSON_SETTINGS);
    await install();
    expect(text()).not.toContain(SECRET);
    expect(readFileSync(secretFile, 'utf8')).toContain(SECRET);
    expect(statSync(secretFile).mode & PERMISSION_BITS).toBe(0o600);
  });

  it('keeps a copy of the file as it was, that only the owner reads', async () => {
    const { install, text, dataDirectory, backups } = bench(PERSON_SETTINGS);
    const before = text();
    await install();
    const [copy] = backups();
    const path = join(dataDirectory, 'hooks', 'backups', copy!);
    expect(readFileSync(path, 'utf8')).toBe(before);
    expect(statSync(path).mode & PERMISSION_BITS).toBe(0o600);
  });

  it('keeps the indentation and the permissions of the file', async () => {
    const { install, text, settingsFile } = bench(PERSON_SETTINGS, { layout: '\t' });
    const mode = statSync(settingsFile).mode;
    await install();
    expect(text()).toContain('\n\t"model"');
    expect(statSync(settingsFile).mode).toBe(mode);
  });

  it('writes through a link to the real file, and the link stays', async () => {
    const { installer, home, settingsFile } = bench();
    const real = join(home, 'dotfiles-settings.json');
    writeFileSync(real, '{}\n');
    symlinkSync(real, settingsFile);
    const status = await installer.status();
    expect(status.settingsFile.endsWith('dotfiles-settings.json')).toBe(true);
    await installer.install(status.fingerprint);
    expect(lstatSync(settingsFile).isSymbolicLink()).toBe(true);
    expect(readFileSync(real, 'utf8')).toContain('SessionStart');
  });

  it('installing twice does not add the hooks twice', async () => {
    const { install, text } = bench(PERSON_SETTINGS);
    await install();
    const once = text();
    await install();
    expect(text()).toBe(once);
  });

  it('is refused when the file changed after it was shown', async () => {
    const { installer, settingsFile, text } = bench(PERSON_SETTINGS);
    const { fingerprint } = await installer.status();
    writeFileSync(settingsFile, '{"model":"haiku"}');
    await expect(installer.install(fingerprint)).rejects.toThrow(ObservationRefused);
    expect(text()).toBe('{"model":"haiku"}');
  });

  it.each([
    ['not json', 'not json at all'],
    ['a list', '[]'],
    ['hooks in another format', '{"hooks":{"Stop":"say done"}}'],
  ])('a settings file that is %s is left alone', async (_what, content) => {
    const { installer, text } = bench(content);
    const status = await installer.status();
    expect(status.state).toBe('unreadable');
    await expect(installer.install(status.fingerprint)).rejects.toThrow(ObservationRefused);
    expect(text()).toBe(content);
  });

  it('is refused on a claude code that may not know these hooks', async () => {
    const { installer, text } = bench(PERSON_SETTINGS, { version: '2.0.10' });
    const before = text();
    const status = await installer.status();
    expect(status.claudeVersionSupported).toBe(false);
    await expect(installer.install(status.fingerprint)).rejects.toThrow(ObservationRefused);
    expect(text()).toBe(before);
  });

  it('a claude code the panel could not find does not stop it', async () => {
    const { install } = bench(PERSON_SETTINGS, { version: null });
    expect((await install()).state).toBe('installed');
  });
});

describe('undoing', () => {
  it('a file nobody touched since goes back byte for byte', async () => {
    const compact = JSON.stringify(PERSON_SETTINGS);
    const { install, uninstall, text } = bench(compact);
    await install();
    expect(text()).not.toBe(compact);
    expect((await uninstall()).state).toBe('not_installed');
    expect(text()).toBe(compact);
  });

  it('a file that did not exist goes away again', async () => {
    const { install, uninstall, settingsFile } = bench();
    await install();
    await uninstall();
    expect(existsSync(settingsFile)).toBe(false);
  });

  it('what the person changed after the installation stays', async () => {
    const { install, uninstall, settings, settingsFile } = bench(PERSON_SETTINGS);
    await install();
    const changed = settings();
    changed.model = 'haiku';
    changed.hooks.Stop.push({ hooks: [{ type: 'command', command: 'say later' }] });
    writeFileSync(settingsFile, `${JSON.stringify(changed, null, 2)}\n`);
    await uninstall();
    expect(settings()).toEqual({
      ...PERSON_SETTINGS,
      model: 'haiku',
      hooks: {
        ...PERSON_SETTINGS.hooks,
        Stop: [
          ...PERSON_SETTINGS.hooks.Stop,
          { hooks: [{ type: 'command', command: 'say later' }] },
        ],
      },
    });
  });

  it('a hook of the person in the same group as ours is kept', async () => {
    const { install, uninstall, settings, settingsFile } = bench({});
    await install();
    const changed = settings() as unknown as {
      hooks: Record<string, { hooks: { type: string; command: string }[] }[]>;
    };
    changed.hooks.Stop![0]!.hooks.push({ type: 'command', command: 'say mine' });
    writeFileSync(settingsFile, JSON.stringify(changed, null, 2));
    await uninstall();
    expect(settings().hooks).toEqual({
      Stop: [{ hooks: [{ type: 'command', command: 'say mine' }] }],
    });
  });

  it('takes the secret away and keeps the copies', async () => {
    const { install, uninstall, secretFile, backups } = bench(PERSON_SETTINGS);
    await install();
    await uninstall();
    expect(existsSync(secretFile)).toBe(false);
    expect(backups().length).toBeGreaterThanOrEqual(1);
  });

  it('is refused when the file changed after it was shown', async () => {
    const { installer, install, settingsFile } = bench(PERSON_SETTINGS);
    await install();
    const { fingerprint } = await installer.status();
    writeFileSync(settingsFile, '{"model":"haiku"}');
    await expect(installer.uninstall(fingerprint)).rejects.toThrow(ObservationRefused);
  });

  it('undoing what was never installed changes nothing', async () => {
    const { uninstall, text } = bench(PERSON_SETTINGS);
    const before = text();
    await uninstall();
    expect(text()).toBe(before);
  });
});

describe('hooks of an older version of the panel', () => {
  it('are shown as outdated and replaced without leaving the old ones', async () => {
    const { install, installer, settings, settingsFile } = bench(PERSON_SETTINGS);
    await install();
    const older = settings() as unknown as { hooks: Record<string, unknown[]> };
    const command = (await installer.status()).hooks[0]!.command;
    Reflect.deleteProperty(older.hooks, 'PostToolBatch');
    older.hooks.PreCompact = [{ hooks: [{ type: 'command', command }] }];
    writeFileSync(settingsFile, `${JSON.stringify(older, null, 2)}\n`);
    expect((await installer.status()).state).toBe('outdated');
    expect((await install()).state).toBe('installed');
    expect(Object.keys(settings().hooks)).not.toContain('PreCompact');
    expect(Object.keys(settings().hooks)).toContain('PostToolBatch');
  });
});

describe('hooks written by the version before the folder and terminal headers', () => {
  const OLDER_COMMAND = (secretFile: string) =>
    `if [ -n "$CROWD_CONTROL_MANAGED" ]; then cat >/dev/null; else curl -q --config '${secretFile}' --header "x-crowd-control-pid: $PPID" --data-binary @- >/dev/null 2>&1; fi; true`;

  async function installedByTheOlderVersion(original: string) {
    const installed = bench(original);
    await installed.install();
    const commands = new Set(
      (await installed.installer.status()).hooks.map((hook) => hook.command),
    );
    let older = installed.text();
    for (const command of commands) {
      older = older.replaceAll(
        JSON.stringify(command),
        JSON.stringify(OLDER_COMMAND(installed.secretFile)),
      );
    }
    writeFileSync(installed.settingsFile, older);
    const record = join(installed.dataDirectory, 'hooks', 'installed.json');
    const { backup } = JSON.parse(readFileSync(record, 'utf8')) as { backup: string | null };
    writeFileSync(
      record,
      JSON.stringify({
        writtenFingerprint: createHash('sha256').update(older).digest('hex'),
        backup,
      }),
    );
    return installed;
  }

  function oursPerEvent(settings: { hooks: Record<string, { hooks?: { command?: string }[] }[]> }) {
    return Object.fromEntries(
      Object.entries(settings.hooks).map(([event, groups]) => [
        event,
        groups
          .flatMap((group) => group.hooks ?? [])
          .filter((entry) => entry.command?.includes('observation.curl')).length,
      ]),
    );
  }

  it('are recognised as installed in an older version', async () => {
    const { installer, text } = await installedByTheOlderVersion(JSON.stringify(PERSON_SETTINGS));
    expect(text()).not.toContain('x-crowd-control-config-dir');
    expect((await installer.status()).state).toBe('outdated');
  });

  it('are replaced on install, never added twice, and the hooks of the person stay', async () => {
    const { install, settings, text, secretFile } = await installedByTheOlderVersion(
      JSON.stringify(PERSON_SETTINGS),
    );
    expect(text()).toContain(JSON.stringify(OLDER_COMMAND(secretFile)));
    expect((await install()).state).toBe('installed');
    expect(text()).not.toContain(JSON.stringify(OLDER_COMMAND(secretFile)));
    const counts = oursPerEvent(settings());
    expect(Object.values(counts).filter((count) => count > 0)).toEqual(Array(10).fill(1));
    expect(settings().hooks.Stop).toContainEqual({
      hooks: [{ type: 'command', command: 'say done' }],
    });
  });

  it('undo after the replacement still gives back the file as it was, byte for byte', async () => {
    const original = JSON.stringify(PERSON_SETTINGS);
    const { install, uninstall, text } = await installedByTheOlderVersion(original);
    await install();
    expect((await uninstall()).state).toBe('not_installed');
    expect(text()).toBe(original);
  });
});

describe('hooks the person added later', () => {
  it('in the same event do not make ours look outdated', async () => {
    const { install, installer, settings, settingsFile } = bench(PERSON_SETTINGS);
    await install();
    const changed = settings() as unknown as { hooks: Record<string, unknown[]> };
    changed.hooks.SessionStart!.push({ hooks: [{ type: 'command', command: 'say hi' }] });
    changed.hooks.PreCompact = [{ hooks: [{ type: 'command', command: 'say compact' }] }];
    writeFileSync(settingsFile, JSON.stringify(changed, null, 2));
    expect((await installer.status()).state).toBe('installed');
  });
});

describe('the address the hooks call', () => {
  it('follows the port of the service when it starts again, only if the hooks are in place', async () => {
    const { installer, install, secretFile } = bench(PERSON_SETTINGS);
    installer.refreshDelivery();
    expect(existsSync(secretFile)).toBe(false);
    await install();
    writeFileSync(secretFile, 'url = "http://127.0.0.1:1/hooks/observation"\n');
    installer.refreshDelivery();
    expect(readFileSync(secretFile, 'utf8')).toContain('127.0.0.1:4317');
  });

  it('never goes through a proxy of the machine', async () => {
    const { install, secretFile } = bench(PERSON_SETTINGS);
    await install();
    expect(readFileSync(secretFile, 'utf8')).toContain('noproxy = "*"');
  });
});

describe('version of claude code', () => {
  it.each([
    ['2.1.331', true],
    ['2.1.332', false],
    ['2.1.333', false],
    ['2.2.0', false],
    ['3.0.0', false],
    ['2.0.999', true],
  ])('%s older than 2.1.332: %s', (version, older) => {
    expect(isOlderVersion(version, '2.1.332')).toBe(older);
  });
});
