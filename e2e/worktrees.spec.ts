import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { E2E_ORIGIN, E2E_PROJECTS } from '../playwright.config.ts';
import { expectNoHorizontalScroll, signIn } from './support.ts';

const FIXTURES = join(import.meta.dirname, '..', 'apps', 'daemon', 'fixtures');

function git(directory: string, ...argumentsList: string[]): void {
  execFileSync(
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
    { stdio: 'ignore' },
  );
}

test('a session opens in a worktree, and a merged one goes away only after the confirmation', async ({
  page,
}) => {
  mkdirSync(join(E2E_PROJECTS, 'repository'), { recursive: true });
  const repository = realpathSync(join(E2E_PROJECTS, 'repository'));
  git(repository, 'init', '-q', '-b', 'main');
  git(repository, 'commit', '-q', '--allow-empty', '-m', 'start');
  const merged = join(E2E_PROJECTS, 'repository-merged');
  const open = join(E2E_PROJECTS, 'repository-open');
  git(repository, 'worktree', 'add', '-q', '-b', 'merged/cart', merged);
  git(repository, 'worktree', 'add', '-q', '-b', 'feat/stock', open);
  cpSync(join(FIXTURES, 'queue'), join(repository, '.claude', 'skills', 'queue'), {
    recursive: true,
  });

  await signIn(page);
  const registered = await page.request.post('/api/projects', {
    data: { path: repository, name: 'Repositório' },
    headers: { origin: E2E_ORIGIN },
  });
  const { project } = (await registered.json()) as { project: { id: string } };
  try {
    await page.reload();
    await page.getByRole('button', { name: 'Opções de Repositório' }).click();
    await page.getByRole('menuitem', { name: /Worktrees/ }).click();

    const rows = page.getByRole('list', { name: 'Worktrees do projeto' }).getByRole('listitem');
    await expect(rows).toHaveCount(3);
    await expect(rows.first()).toContainText('principal');
    await expect(rows.nth(1)).toContainText('merged/cart');
    await expect(rows.nth(1)).toContainText('Limpa');
    await expectNoHorizontalScroll(page);

    await page.getByRole('button', { name: 'Abrir sessão nesta worktree, feat/stock' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'feat/stock' })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('link', { name: 'feat/stock' })).toBeVisible();

    await page.getByRole('button', { name: 'Ver o que dá para limpar' }).click();
    await expect(page.getByText('entrega de merged/cart já mergeada')).toBeVisible();
    await page.getByRole('button', { name: 'Limpar 1 worktree…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Limpar worktrees' });
    await expect(dialog).toContainText(merged);
    await expect(dialog).not.toContainText(open);
    expect(existsSync(merged)).toBe(true);

    await dialog.getByRole('button', { name: 'Limpar', exact: true }).click();
    await expect(page.getByText('1 worktree limpa')).toBeVisible();
    await expect(rows).toHaveCount(2);
    expect(existsSync(merged)).toBe(false);
    expect(existsSync(open)).toBe(true);
  } finally {
    await page.request.delete(`/api/projects/${project.id}`, { headers: { origin: E2E_ORIGIN } });
  }
});
