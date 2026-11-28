import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  type AssistantSettings,
  DEFAULT_ASSISTANT_SETTINGS,
  type PersonaView,
  settingsWithIdentity,
} from '@crowd-control/protocol';
import { describe, expect, it, vi } from 'vitest';
import { createPersonaFile } from './persona-file.ts';

const DEFAULT = '---\nhonestidade: 90\nhumor: 75\n---\nVocê é {nome}, com humor {humor}.\n';

function bench(settings: Partial<AssistantSettings> = {}) {
  const dataDirectory = mkdtempSync(join(tmpdir(), 'persona-'));
  const loaded: PersonaView[] = [];
  let tick = 0;
  const file = createPersonaFile({
    folder: () => dataDirectory,
    settings: () => ({ ...DEFAULT_ASSISTANT_SETTINGS, name: 'Case', ...settings }),
    now: () => new Date(Date.UTC(2026, 10, 28, 12, 0, tick++)),
    onLoaded: (view) => loaded.push(view),
    defaultSource: DEFAULT,
  });
  const write = (text: string) => {
    writeFileSync(file.path(), text);
  };
  return { dataDirectory, file, loaded, write };
}

describe('the assistant file of a folder', () => {
  it('is created in the .claude folder of the folder from the default, and the prompt carries the name', () => {
    const { file, dataDirectory } = bench();
    expect(file.current()).toEqual({
      honesty: 90,
      humor: 75,
      prompt: 'Você é Case, com humor 75.',
    });
    expect(file.path()).toBe(join(dataDirectory, '.claude', 'assistant.md'));
    expect(readFileSync(file.path(), 'utf8')).toBe(DEFAULT);
  });

  it('a local file beside it takes precedence, and the name in its header wins over the settings', () => {
    const { file, dataDirectory } = bench();
    file.current();
    writeFileSync(
      join(dataDirectory, '.claude', 'assistant.local.md'),
      '---\nname: Hub\nhonestidade: 60\nhumor: 20\n---\nVocê é {nome}.\n',
    );
    expect(file.path()).toBe(join(dataDirectory, '.claude', 'assistant.local.md'));
    expect(file.current()).toEqual({ honesty: 60, humor: 20, prompt: 'Você é Hub.' });
    expect(file.identity()).toEqual({ name: 'Hub' });
  });

  it('the identity in the file wins over the settings, key by key', () => {
    expect(
      settingsWithIdentity(DEFAULT_ASSISTANT_SETTINGS, {
        name: 'Hub',
        wakePhrases: ['ei {nome}'],
        voice: 'pm_santa',
        color: '#3ba',
        model: 'opus',
      }),
    ).toEqual({
      ...DEFAULT_ASSISTANT_SETTINGS,
      name: 'Hub',
      wakePhrases: ['ei {nome}'],
      voice: 'pm_santa',
      color: '#3ba',
      model: 'opus',
    });
    expect(settingsWithIdentity(DEFAULT_ASSISTANT_SETTINGS, {})).toEqual(
      DEFAULT_ASSISTANT_SETTINGS,
    );
  });

  it('a change of the same size is read too', () => {
    const { file, write } = bench();
    file.reload();
    write('---\nhonestidade: 90\nhumor: 41\n---\nVocê é {nome}, com humor {humor}.\n');
    expect(file.current().humor).toBe(41);
    write('---\nhonestidade: 90\nhumor: 42\n---\nVocê é {nome}, com humor {humor}.\n');
    expect(file.current().humor).toBe(42);
  });

  it('a change to the file reaches the next turn, with no restart', () => {
    const { file, write, loaded } = bench();
    file.current();
    write('---\nhonestidade: 95\nhumor: 40\n---\nOutro jeito, {nome}.\n');
    expect(file.current()).toEqual({ honesty: 95, humor: 40, prompt: 'Outro jeito, Case.' });
    expect(loaded.at(-1)).toMatchObject({ honesty: 95, humor: 40, problem: null });
  });

  it('a broken header keeps the last valid file and says where the error is', () => {
    const { file, write } = bench();
    file.reload();
    write('---\nhonestidade: 95\nhumor: 40\n---\nOutro.\n');
    file.current();
    write('---\nhonestidade: 95\nhumor: muito\n---\nOutro.\n');
    expect(file.current().humor).toBe(40);
    expect(file.view().problem).toEqual({ line: 3, problem: 'not_a_number', setting: 'humor' });
  });

  it('an unchanged file is not read again', () => {
    const { file, loaded } = bench();
    file.reload();
    file.reload();
    expect(loaded).toHaveLength(1);
  });

  it('a file that cannot be read keeps the last valid persona and says so', () => {
    const { file } = bench({ personaPath: '/dev/null/persona.md' });
    expect(file.current().humor).toBe(75);
    expect(file.view().problem).toEqual({ line: 0, problem: 'unreadable', setting: null });
  });

  it('another persona is another file: a relative path is inside the home of the assistant', () => {
    const { file, dataDirectory } = bench({ personaPath: 'outra.md' });
    file.current();
    expect(file.path()).toBe(join(dataDirectory, 'outra.md'));
    expect(existsSync(join(dataDirectory, 'outra.md'))).toBe(true);
  });

  it('a path that starts with ~ is under the home folder', () => {
    const { file } = bench({ personaPath: '~/qualquer/persona.md' });
    expect(file.path()).toBe(join(homedir(), 'qualquer', 'persona.md'));
  });

  it('restoring the default keeps a copy of the text of the person', () => {
    const { file, write } = bench();
    file.reload();
    write('---\nhonestidade: 10\nhumor: 10\n---\nMeu texto.\n');
    const { path, backup } = file.restore();
    expect(readFileSync(path, 'utf8')).toBe(DEFAULT);
    expect(backup).not.toBeNull();
    expect(readFileSync(backup ?? '', 'utf8')).toContain('Meu texto.');
    expect(file.current().humor).toBe(75);
  });

  it('restoring with no file yet has no copy to keep', () => {
    const { file } = bench({ personaPath: 'nova/persona.md' });
    expect(file.restore().backup).toBeNull();
  });

  it('a default persona that does not read stops the service at once', () => {
    expect(() =>
      createPersonaFile({
        folder: () => tmpdir(),
        settings: () => DEFAULT_ASSISTANT_SETTINGS,
        now: () => new Date(),
        onLoaded: () => undefined,
        defaultSource: 'sem cabeçalho',
      }),
    ).toThrow(/default persona/);
  });

  it('the default persona of the package is the one used when none is given', () => {
    const dataDirectory = mkdtempSync(join(tmpdir(), 'persona-'));
    const file = createPersonaFile({
      folder: () => dataDirectory,
      settings: () => ({ ...DEFAULT_ASSISTANT_SETTINGS, name: 'Case' }),
      now: () => new Date(),
      onLoaded: () => undefined,
    });
    expect(file.current().prompt).toContain('Você é Case');
  });

  it('a watched file is read again when it changes on disk, and no longer once the watch stops', () => {
    vi.useFakeTimers();
    const { file, write, loaded } = bench();
    file.reload();
    const stop = file.watch();
    write('---\nhonestidade: 50\nhumor: 50\n---\nNovo.\n');
    vi.advanceTimersByTime(400);
    expect(loaded.at(-1)?.humor).toBe(50);
    stop();
    write('---\nhonestidade: 60\nhumor: 60\n---\nNovo.\n');
    vi.advanceTimersByTime(4000);
    expect(loaded.at(-1)?.humor).toBe(50);
    vi.useRealTimers();
  });
});
