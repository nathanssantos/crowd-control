import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createProjectVoices, PROJECT_VOICES_FILE } from './project-voices.ts';

function folders() {
  const root = mkdtempSync(join(tmpdir(), 'crowd-control-voices-'));
  const dataDirectory = join(root, 'data');
  const shop = join(root, 'shop');
  mkdirSync(shop);
  return { root, dataDirectory, shop, file: join(dataDirectory, PROJECT_VOICES_FILE) };
}

describe('the voice kept per project', () => {
  it('nothing kept yet is no voice, and reading writes no file', () => {
    const { dataDirectory, shop, file } = folders();
    const voices = createProjectVoices({ dataDirectory });
    expect(voices.voiceOf(shop)).toBeNull();
    expect(() => statSync(file)).toThrow();
  });

  it('the last voice kept wins, and a new reader of the same folder reads it back', () => {
    const { dataDirectory, shop } = folders();
    const voices = createProjectVoices({ dataDirectory });
    voices.keep(shop, 'pf_dora');
    voices.keep(shop, 'pm_santa');
    expect(voices.voiceOf(shop)).toBe('pm_santa');
    expect(createProjectVoices({ dataDirectory }).voiceOf(shop)).toBe('pm_santa');
  });

  it('the file holds only the folder and the voice, and only the owner reads it', () => {
    const { dataDirectory, shop, file } = folders();
    createProjectVoices({ dataDirectory }).keep(shop, 'pm_alex');
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      version: 1,
      projects: [{ folder: shop, voice: 'pm_alex' }],
    });
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it('the same folder reached through a link is the same project', () => {
    const { root, dataDirectory, shop, file } = folders();
    const link = join(root, 'shop-link');
    symlinkSync(shop, link);
    const voices = createProjectVoices({ dataDirectory });
    voices.keep(link, 'pf_dora');
    voices.keep(shop, 'pm_santa');
    expect(voices.voiceOf(link)).toBe('pm_santa');
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({
      projects: [{ folder: link, voice: 'pm_santa' }],
    });
  });

  it('a file that does not read counts as nothing kept, and the next voice writes it whole again', () => {
    for (const broken of ['{ not json', '{"version":2,"projects":[]}', '{"version":1}']) {
      const { dataDirectory, shop, file } = folders();
      mkdirSync(dataDirectory, { recursive: true });
      writeFileSync(file, broken);
      const voices = createProjectVoices({ dataDirectory });
      expect(voices.voiceOf(shop)).toBeNull();
      voices.keep(shop, 'pf_dora');
      expect(createProjectVoices({ dataDirectory }).voiceOf(shop)).toBe('pf_dora');
    }
  });
});
