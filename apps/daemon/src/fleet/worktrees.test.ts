import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createWorktreeReader,
  parseWorktrees,
  PruneRefused,
  WorktreesFailed,
} from './worktrees.ts';

function git(directory: string, ...argumentsList: string[]): string {
  return execFileSync(
    'git',
    [
      '-C',
      directory,
      '-c',
      'user.name=tester',
      '-c',
      'user.email=tester@example.test',
      ...argumentsList,
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
  );
}

function repository() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'crowd-control-worktrees-')));
  const project = join(root, 'shop');
  mkdirSync(project);
  git(project, 'init', '-q', '-b', 'main');
  git(project, 'commit', '-q', '--allow-empty', '-m', 'start');
  const add = (name: string) => {
    const path = join(root, name);
    git(project, 'worktree', 'add', '-q', '-b', `feat/${name}`, path);
    return path;
  };
  return { root, project, add };
}

function reader(overrides: Partial<Parameters<typeof createWorktreeReader>[0]> = {}) {
  return createWorktreeReader({
    python: 'python3',
    personalSkillsDirectory: '/no/personal/skills',
    sessionsIn: () => [],
    ...overrides,
  });
}

describe('the worktrees of a project', () => {
  it('come with the branch, the state and the age of each one', async () => {
    const { project, add } = repository();
    const clean = add('checkout');
    const changed = add('supplier');
    writeFileSync(join(changed, 'notes.txt'), 'draft');
    const { available, worktrees } = await reader().list(project);
    expect(available).toBe(true);
    expect(worktrees.map(({ path, main, branch, state }) => [path, main, branch, state])).toEqual([
      [project, true, 'main', 'clean'],
      [clean, false, 'feat/checkout', 'clean'],
      [changed, false, 'feat/supplier', 'changed'],
    ]);
    expect(worktrees[2]?.changedFiles).toBe(1);
    expect(Date.parse(worktrees[1]?.lastCommitAt ?? '')).not.toBeNaN();
    expect(Date.parse(worktrees[1]?.createdAt ?? '')).not.toBeNaN();
  });

  it('one whose folder is gone is shown as missing', async () => {
    const { project, add } = repository();
    const gone = add('gone');
    rmSync(gone, { recursive: true });
    const { worktrees } = await reader().list(project);
    expect(worktrees[1]).toMatchObject({ path: gone, state: 'missing', createdAt: null });
  });

  it('say which sessions of the panel live in each one', async () => {
    const { project, add } = repository();
    const path = add('checkout');
    const listing = await reader({
      sessionsIn: (directory) => (directory === path ? ['s7'] : []),
    }).list(project);
    expect(listing.worktrees.map((worktree) => worktree.sessionIds)).toEqual([[], ['s7']]);
  });

  it('a folder that is not a repository has none to show', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'crowd-control-folder-'));
    expect(await reader().list(folder)).toEqual({
      available: false,
      worktrees: [],
      canPrune: false,
    });
  });

  it('a detached and locked one is read as such', () => {
    expect(
      parseWorktrees('worktree /a\nHEAD abc\ndetached\nlocked by hand\n\nworktree /b\nbare\n'),
    ).toEqual([
      { path: '/a', head: 'abc', branch: null, locked: true, missing: false },
      { path: '/b', head: null, branch: null, locked: false, missing: false },
    ]);
  });

  it('only a worktree of this project can be found by its path', async () => {
    const { project, add, root } = repository();
    const path = add('checkout');
    expect((await reader().find(project, path))?.branch).toBe('feat/checkout');
    expect(await reader().find(project, root)).toBeNull();
    expect(await reader().find(project, `${project}/../checkout`)).toBeNull();
  });
});

describe('cleaning worktrees', () => {
  const GOES = {
    path: '/w/merged',
    branch: 'feat/merged',
    head: 'abc',
    action: 'remove',
    reason: 'entrega já mergeada',
  };
  const GHOST = { path: '/w/ghost', branch: null, head: null, action: 'prune', reason: 'sumiu' };
  const STAYS = { path: '/w/open', branch: 'feat/open', head: 'def', action: 'keep', reason: 'x' };

  function pruner(answers: unknown[]) {
    const project = mkdtempSync(join(tmpdir(), 'crowd-control-prune-'));
    const skill = join(project, '.claude', 'skills', 'queue');
    mkdirSync(skill, { recursive: true });
    writeFileSync(join(skill, 'prune_worktrees.py'), '');
    const calls: string[][] = [];
    const worktrees = reader({
      run: (argumentsList) => {
        calls.push(argumentsList.slice(1));
        return Promise.resolve(JSON.stringify(answers[calls.length - 1]));
      },
    });
    return { project, calls, worktrees };
  }

  it('the plan is read from the script of the skill and removes nothing', async () => {
    const { project, calls, worktrees } = pruner([{ applied: false, worktrees: [GOES, STAYS] }]);
    const plan = await worktrees.prunePlan(project);
    expect(calls).toEqual([[]]);
    expect(plan.applied).toBe(false);
    expect(plan.decisions).toEqual([
      { ...GOES, backup: null, archive: null },
      { ...STAYS, backup: null, archive: null },
    ]);
  });

  it('what the person confirmed is removed, after the plan is read again', async () => {
    const plan = { applied: false, worktrees: [GOES, GHOST, STAYS] };
    const done = {
      applied: true,
      worktrees: [{ ...GOES, backup: 'refs/backup/merged-abc' }, GHOST, STAYS],
    };
    const { project, calls, worktrees } = pruner([plan, done]);
    const result = await worktrees.prune(project, ['/w/ghost', '/w/merged']);
    expect(calls).toEqual([[], ['--apply']]);
    expect(result.decisions[0]?.backup).toBe('refs/backup/merged-abc');
  });

  it.each([
    ['one more would go', ['/w/merged']],
    ['one fewer would go', ['/w/merged', '/w/ghost', '/w/open']],
    ['another one would go', ['/w/merged', '/w/other']],
  ])('is refused when %s than the person confirmed', async (_what, confirmed) => {
    const { project, calls, worktrees } = pruner([
      { applied: false, worktrees: [GOES, GHOST, STAYS] },
    ]);
    await expect(worktrees.prune(project, confirmed)).rejects.toThrow(PruneRefused);
    expect(calls).toEqual([[]]);
  });

  it('a project without the skill is told so', async () => {
    const project = mkdtempSync(join(tmpdir(), 'crowd-control-prune-'));
    await expect(reader().prunePlan(project)).rejects.toThrow(PruneRefused);
  });

  it('an answer in another format is a failure, never an empty list', async () => {
    const { project, worktrees } = pruner([{ nothing: true }]);
    await expect(worktrees.prunePlan(project)).rejects.toThrow(WorktreesFailed);
  });
});
