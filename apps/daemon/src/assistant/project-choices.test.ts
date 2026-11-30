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
import { createProjectChoices, PROJECT_CHOICES_FILE } from './project-choices.ts';

function folders() {
  const root = mkdtempSync(join(tmpdir(), 'crowd-control-choices-'));
  const dataDirectory = join(root, 'data');
  const shop = join(root, 'shop');
  mkdirSync(shop);
  return { root, dataDirectory, shop, file: join(dataDirectory, PROJECT_CHOICES_FILE) };
}

describe('the choices kept per project', () => {
  it('nothing chosen yet is no choice, and no file is written for reading', () => {
    const { dataDirectory, shop, file } = folders();
    const choices = createProjectChoices({ dataDirectory });
    expect(choices.of(shop)).toBeNull();
    expect(() => statSync(file)).toThrow();
  });

  it('a choice is merged into what the project had, and read back by a new reader of the same folder', () => {
    const { dataDirectory, shop } = folders();
    const choices = createProjectChoices({ dataDirectory });
    choices.choose(shop, { voice: 'pf_dora' });
    choices.choose(shop, { model: 'haiku', effort: 'low' });
    const expected = { folder: shop, voice: 'pf_dora', model: 'haiku', effort: 'low' };
    expect(choices.of(shop)).toEqual(expected);
    expect(createProjectChoices({ dataDirectory }).of(shop)).toEqual(expected);
  });

  it('the file holds only the folder and the choices, and only the owner reads it', () => {
    const { dataDirectory, shop, file } = folders();
    createProjectChoices({ dataDirectory }).choose(shop, { voice: 'pm_alex' });
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      version: 1,
      projects: [{ folder: shop, voice: 'pm_alex' }],
    });
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it('the same folder reached through a link is the same project', () => {
    const { root, dataDirectory, shop } = folders();
    const link = join(root, 'shop-link');
    symlinkSync(shop, link);
    const choices = createProjectChoices({ dataDirectory });
    choices.choose(link, { voice: 'pf_dora' });
    choices.choose(shop, { voice: 'pm_santa' });
    expect(choices.of(shop)).toEqual({ folder: link, voice: 'pm_santa' });
  });

  it('a file that does not read counts as nothing chosen, and the next choice writes it whole again', () => {
    for (const broken of ['{ not json', '{"version":2,"projects":[]}', '{"version":1}']) {
      const { dataDirectory, shop, file } = folders();
      mkdirSync(dataDirectory, { recursive: true });
      writeFileSync(file, broken);
      const choices = createProjectChoices({ dataDirectory });
      expect(choices.of(shop)).toBeNull();
      choices.choose(shop, { effort: null });
      expect(createProjectChoices({ dataDirectory }).of(shop)).toEqual({
        folder: shop,
        effort: null,
      });
    }
  });
});
