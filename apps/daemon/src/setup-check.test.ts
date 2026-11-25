import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createSetupCheck, SetupCheckFailed, type SetupCheckOptions } from './setup-check.ts';

const FIXTURE_SETUP_SKILL = fileURLToPath(new URL('../fixtures/setup-project', import.meta.url));
const CHECKED_AT = '2026-11-25T12:00:00.000Z';

function workspace(withSkill = true): { project: string; options: SetupCheckOptions } {
  const root = mkdtempSync(join(tmpdir(), 'crowd-control-setup-'));
  const project = join(root, 'project');
  mkdirSync(join(project, '.claude', 'skills'), { recursive: true });
  if (withSkill) {
    cpSync(FIXTURE_SETUP_SKILL, join(project, '.claude', 'skills', 'setup-project'), {
      recursive: true,
    });
  }
  return {
    project,
    options: {
      python: 'python3',
      personalSkillsDirectory: join(root, 'no-personal-skills'),
      now: () => new Date(CHECKED_AT),
    },
  };
}

describe('the setup check of a project', () => {
  it('a project without the setup skill has no check to run', async () => {
    const { project, options } = workspace(false);
    expect(await createSetupCheck(options).check(project)).toEqual({
      available: false,
      report: null,
    });
  });

  it('says what is missing, how to fix each thing, and names the keys without their values', async () => {
    const { project, options } = workspace();
    expect(await createSetupCheck(options).check(project)).toEqual({
      available: true,
      report: {
        checkedAt: CHECKED_AT,
        missingRequired: ['java 21'],
        missingOptional: ['docker'],
        missingKeys: ['BOARD_API_TOKEN'],
        presentKeys: ['GITHUB_TOKEN'],
        fixes: {
          'java 21': 'install JDK 21 and point JAVA_HOME at it',
          docker: 'open Docker Desktop',
        },
        keysFile: '/repos/shop/.env.local',
      },
    });
  });

  it('an answer that is not the expected one is a failure of the check, not a clean result', async () => {
    const { project, options } = workspace();
    writeFileSync(join(project, '.claude', 'doctor-broken'), '');
    await expect(createSetupCheck(options).check(project)).rejects.toBeInstanceOf(SetupCheckFailed);
  });
});
