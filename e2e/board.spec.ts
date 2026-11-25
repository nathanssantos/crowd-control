import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { E2E_PROJECT_NAME, E2E_PROJECTS } from '../playwright.config.ts';
import { signInWithProject } from './support.ts';

const CLAUDE = join(E2E_PROJECTS, E2E_PROJECT_NAME, '.claude');
const BOARD_STATE = join(CLAUDE, 'board-state.json');
const PANEL_FILE = join(CLAUDE, 'crowd-control.json');

function statusOnTheBoard(key: string): string | undefined {
  if (!existsSync(BOARD_STATE)) return undefined;
  return (JSON.parse(readFileSync(BOARD_STATE, 'utf8')) as Record<string, string>)[key];
}

async function openBoard(page: Page): Promise<void> {
  await signInWithProject(page);
  await page.getByRole('link', { name: 'Tarefas' }).click();
  await page.getByRole('radio', { name: 'Quadro' }).click();
  const collected = page.waitForResponse('**/work/refresh');
  await page.getByRole('button', { name: 'Atualizar tarefas de Loja' }).click();
  await collected;
  await expect(column(page, 'ready to start').getByRole('listitem')).toHaveCount(1);
  await expect(page.getByText('Estado final: o painel não move para cá.')).toBeVisible();
}

function column(page: Page, name: string): Locator {
  return page.getByRole('list', { name, exact: true });
}

async function middleOf(target: Locator): Promise<{ x: number; y: number }> {
  const box = await target.boundingBox();
  if (!box) throw new Error('the target is not on the screen');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function dragCard(page: Page, title: string, toColumn: string): Promise<void> {
  const card = page.getByRole('listitem').filter({ hasText: title });
  const from = await middleOf(card.getByText(title));
  const to = await middleOf(column(page, toColumn).locator('..'));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 12, from.y + 4, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
}

test.afterEach(() => {
  for (const file of [BOARD_STATE, PANEL_FILE]) rmSync(file, { force: true });
});

test('a card dragged to a column asks before it is written, and then shows the status of the board', async ({
  page,
}) => {
  await openBoard(page);
  await dragCard(page, 'Supplier screen', 'development');

  const dialog = page.getByRole('dialog', { name: 'Mover SHOP-3' });
  await expect(dialog).toContainText('SHOP-3 sai de "ready to start" e vai para "development".');
  await expect(dialog).toContainText('A mudança é escrita no board na hora.');
  await expect(dialog).toContainText('A skill conferiu: este passo existe.');
  expect(statusOnTheBoard('SHOP-3')).toBeUndefined();

  await dialog.getByRole('button', { name: 'Mover para development' }).click();
  await expect(dialog).toBeHidden();
  await expect(column(page, 'development')).toContainText('Supplier screen');
  await expect(page.getByText('SHOP-3 está em "development" no board.')).toBeVisible();
  expect(statusOnTheBoard('SHOP-3')).toBe('development');

  await page.reload();
  await expect(column(page, 'development')).toContainText('Supplier screen');
});

test('a card dropped on a closed column stays where it was and nothing is asked', async ({
  page,
}) => {
  await openBoard(page);
  await dragCard(page, 'Supplier screen', 'done');
  await expect(column(page, 'ready to start')).toContainText('Supplier screen');
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(statusOnTheBoard('SHOP-3')).toBeUndefined();
});

test('with the keyboard, "Mover para…" does the same, and the skill may refuse with its reason', async ({
  page,
}) => {
  await openBoard(page);
  await page.getByRole('button', { name: 'Opções de SHOP-3' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Pedir a um agente' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Mover para…' })).toBeFocused();
  await page.keyboard.press('Enter');

  const dialog = page.getByRole('dialog', { name: 'Mover SHOP-3' });
  await expect(dialog.getByRole('radio', { name: 'done' })).toHaveCount(0);
  await dialog.getByRole('radio', { name: 'review' }).focus();
  await page.keyboard.press('Space');
  await expect(dialog.getByRole('alert')).toContainText('Campos que faltam no card: Test notes.');
  await expect(dialog.getByRole('button', { name: 'Mover para review' })).toBeDisabled();

  await page.keyboard.press('ArrowUp');
  const development = dialog.getByRole('radio', { name: 'development' });
  await expect(development).toBeFocused();
  await page.keyboard.press('Space');
  await expect(development).toBeChecked();
  const confirm = dialog.getByRole('button', { name: 'Mover para development' });
  await expect(confirm).toBeEnabled();
  await confirm.focus();
  await page.keyboard.press('Enter');
  await expect(column(page, 'development')).toContainText('Supplier screen');
  await expect(
    column(page, 'development').getByRole('button', { name: 'Opções de SHOP-3' }),
  ).toBeFocused();
});

test('a card that moved on the board meanwhile is not moved from where the person saw it', async ({
  page,
}) => {
  await openBoard(page);
  writeFileSync(BOARD_STATE, JSON.stringify({ 'SHOP-3': 'backlog' }));
  await dragCard(page, 'Supplier screen', 'development');
  const dialog = page.getByRole('dialog', { name: 'Mover SHOP-3' });
  await expect(dialog.getByRole('alert')).toContainText(
    'No board, este card já está em "backlog".',
  );
  await expect(dialog.getByRole('button', { name: 'Mover para development' })).toBeDisabled();
  expect(statusOnTheBoard('SHOP-3')).toBe('backlog');
});

test('the actions a project declares open the request already written, and send nothing', async ({
  page,
}) => {
  writeFileSync(
    PANEL_FILE,
    JSON.stringify({
      actions: [
        {
          label: 'Implementar',
          icon: 'build',
          request: '/implement {key}\n{url}',
          to: 'new_session',
        },
        { label: 'Quebrada' },
      ],
    }),
  );
  await openBoard(page);
  await expect(page.getByText(/^Ação 2:/)).toBeVisible();
  await page.getByRole('button', { name: 'Implementar: SHOP-3' }).click();

  const dialog = page.getByRole('dialog', { name: 'Novo pedido' });
  await expect(dialog.getByLabel('Pedido', { exact: true })).toHaveValue(
    '/implement SHOP-3\nhttps://example.test/t/SHOP-3',
  );
  await expect(dialog.getByRole('radio', { name: /Sessão nova/ })).toBeChecked();
  await expect(page).toHaveURL(/\/work$/);
});
