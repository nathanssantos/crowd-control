import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { assistantHomeOf, commitHomeChange, ensureAssistantHome } from './assistant-home.ts';

function gitLog(home: string): string[] {
  return execFileSync('git', ['-C', home, 'log', '--format=%s'], { encoding: 'utf8' })
    .trim()
    .split('\n');
}

describe('the assistant home', () => {
  it('lives next to the projects, unless a home was chosen', () => {
    expect(assistantHomeOf({ chosenHome: null, projectsFolder: '/Users/me/dev' })).toBe(
      '/Users/me/dev/assistant',
    );
    expect(assistantHomeOf({ chosenHome: '/elsewhere', projectsFolder: '/Users/me/dev' })).toBe(
      '/elsewhere',
    );
  });

  it('is created with its layout and a local git repository, once', async () => {
    const projects = mkdtempSync(join(tmpdir(), 'crowd-control-home-'));
    const home = await ensureAssistantHome(join(projects, 'assistant'));
    for (const entry of ['CLAUDE.md', 'MEMORY.md', 'memory', 'projects', '.git']) {
      expect(existsSync(join(home, entry))).toBe(true);
    }
    expect(readFileSync(join(home, 'CLAUDE.md'), 'utf8')).toContain('.claude/assistant.md');
    expect(readFileSync(join(home, 'CLAUDE.md'), 'utf8')).toContain(
      'Antes de agir num projeto, leia o cartão dele',
    );
    expect(existsSync(join(projects, 'CLAUDE.md'))).toBe(false);
    writeFileSync(join(home, 'CLAUDE.md'), '# meu texto\n');
    await ensureAssistantHome(home);
    expect(readFileSync(join(home, 'CLAUDE.md'), 'utf8')).toBe('# meu texto\n');
    expect(gitLog(home)).toEqual(['Start the assistant home']);
  });

  it('commits each change, and nothing when nothing changed', async () => {
    const home = await ensureAssistantHome(mkdtempSync(join(tmpdir(), 'crowd-control-home-')));
    expect(await commitHomeChange({ home, message: 'Nothing' })).toBe(false);
    writeFileSync(join(home, 'MEMORY.md'), '- canal de deploy\n');
    expect(await commitHomeChange({ home, message: 'Remember the deploy channel' })).toBe(true);
    expect(gitLog(home)[0]).toBe('Remember the deploy channel');
  });

  it('a git that fails reports the failure', async () => {
    const home = mkdtempSync(join(tmpdir(), 'crowd-control-home-'));
    await expect(
      ensureAssistantHome(home, () => Promise.reject(new Error('git is missing'))),
    ).rejects.toThrow('git is missing');
  });
});
