import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { frontMatterOf, listSkills } from './skills-catalog.ts';

function folders(): { project: string; personal: string } {
  const root = mkdtempSync(join(tmpdir(), 'crowd-control-skills-'));
  return { project: join(root, 'project'), personal: join(root, 'personal') };
}

function writeSkill(directory: string, folder: string, text: string): void {
  mkdirSync(join(directory, folder), { recursive: true });
  writeFileSync(join(directory, folder, 'SKILL.md'), text);
}

describe('the skills a project offers', () => {
  it('come from the project and from the person, each with name and description', () => {
    const { project, personal } = folders();
    writeSkill(
      join(project, '.claude', 'skills'),
      'deliver',
      '---\nname: deliver\ndescription: Takes a branch to an open review.\n---\n# Deliver\n',
    );
    writeSkill(
      personal,
      'queue',
      '---\nname: queue\ndescription: "Status sweep: reviews and board."\n---\n',
    );
    expect(listSkills(project, personal)).toEqual([
      {
        name: 'deliver',
        description: 'Takes a branch to an open review.',
        userInvocable: true,
        source: 'project',
        alsoInProject: false,
      },
      {
        name: 'queue',
        description: 'Status sweep: reviews and board.',
        userInvocable: true,
        source: 'personal',
        alsoInProject: false,
      },
    ]);
  });

  it('the personal copy wins, and says that the project has one too', () => {
    const { project, personal } = folders();
    writeSkill(
      join(project, '.claude', 'skills'),
      'review',
      '---\nname: review\ndescription: Project one.\n---\n',
    );
    writeSkill(personal, 'review', '---\nname: review\ndescription: Personal one.\n---\n');
    expect(listSkills(project, personal)).toEqual([
      {
        name: 'review',
        description: 'Personal one.',
        userInvocable: true,
        source: 'personal',
        alsoInProject: true,
      },
    ]);
  });

  it('a skill without a header takes the name of its folder', () => {
    const { project, personal } = folders();
    writeSkill(join(project, '.claude', 'skills'), 'notes', '# Just text\n');
    expect(listSkills(project, personal)).toMatchObject([{ name: 'notes', description: '' }]);
  });

  it('a skill marked as not for the person is listed as such', () => {
    const { project, personal } = folders();
    writeSkill(
      join(project, '.claude', 'skills'),
      'inner',
      '---\nname: inner\ndescription: Used by other skills.\nuser-invocable: false\n---\n',
    );
    expect(listSkills(project, personal)).toMatchObject([{ name: 'inner', userInvocable: false }]);
  });

  it('a folder without a skill file and a missing folder list nothing', () => {
    const { project, personal } = folders();
    mkdirSync(join(project, '.claude', 'skills', 'empty'), { recursive: true });
    expect(listSkills(project, personal)).toEqual([]);
  });
});

describe('the header of a skill file', () => {
  it('reads a description folded over several lines', () => {
    const fields = frontMatterOf(
      '---\nname: survey\ndescription: >-\n  Surveys a whole epic\n  across cards and code.\nmodel: opus\n---\nbody',
    );
    expect(Object.fromEntries(fields)).toEqual({
      name: 'survey',
      description: 'Surveys a whole epic across cards and code.',
      model: 'opus',
    });
  });

  it('keeps a colon inside the value and drops the quotes around it', () => {
    const fields = frontMatterOf('---\ndescription: \'Use for: "abre o PR".\'\n---\n');
    expect(fields.get('description')).toBe('Use for: "abre o PR".');
  });

  it('a file without a header has no fields', () => {
    expect(frontMatterOf('# Title\nname: not-a-header\n').size).toBe(0);
  });
});
