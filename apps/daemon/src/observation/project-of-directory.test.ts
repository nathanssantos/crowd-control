import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { projectOfDirectory } from './project-of-directory.ts';

function folders() {
  const root = mkdtempSync(join(tmpdir(), 'crowd-control-directory-'));
  const shop = join(root, 'shop');
  const worktree = join(root, 'shop-fix');
  const elsewhere = join(root, 'elsewhere');
  mkdirSync(join(shop, 'src'), { recursive: true });
  mkdirSync(join(shop, '.git', 'worktrees', 'shop-fix'), { recursive: true });
  mkdirSync(join(worktree, 'src'), { recursive: true });
  mkdirSync(elsewhere);
  writeFileSync(join(worktree, '.git'), `gitdir: ${join(shop, '.git', 'worktrees', 'shop-fix')}\n`);
  return { root, shop, worktree, elsewhere };
}

describe('the project of a folder', () => {
  it('is the one whose folder contains it', () => {
    const { shop } = folders();
    const projects = [{ id: 'p1', path: shop }];
    expect(projectOfDirectory(join(shop, 'src'), projects)?.id).toBe('p1');
    expect(projectOfDirectory(shop, projects)?.id).toBe('p1');
  });

  it('the closest one wins in any order of the list, and the list stays as it was given', () => {
    const { shop } = folders();
    const inner = join(shop, 'src');
    const projects = [
      { id: 'inner', path: inner },
      { id: 'outer', path: shop },
    ];
    const given = projects.map((project) => project.id);
    expect(projectOfDirectory(inner, projects)?.id).toBe('inner');
    expect(projects.map((project) => project.id)).toEqual(given);
  });

  it('is the one the worktree belongs to, wherever the worktree lives', () => {
    const { shop, worktree } = folders();
    expect(projectOfDirectory(join(worktree, 'src'), [{ id: 'p1', path: shop }])?.id).toBe('p1');
  });

  it('is the closest one when a project lives inside another', () => {
    const { shop } = folders();
    const inner = join(shop, 'src');
    const projects = [
      { id: 'outer', path: shop },
      { id: 'inner', path: inner },
    ];
    expect(projectOfDirectory(inner, projects)?.id).toBe('inner');
  });

  it('is none for a folder that only starts with the same letters', () => {
    const { root, shop } = folders();
    mkdirSync(join(root, 'shopping'));
    expect(projectOfDirectory(join(root, 'shopping'), [{ id: 'p1', path: shop }])).toBeNull();
  });

  it('is none for a folder that is not of any project, or that does not exist', () => {
    const { shop, elsewhere, root } = folders();
    const projects = [{ id: 'p1', path: shop }];
    expect(projectOfDirectory(elsewhere, projects)).toBeNull();
    expect(projectOfDirectory(join(root, 'gone', 'away'), projects)).toBeNull();
  });
});
