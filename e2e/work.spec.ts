import { expect, type Page, test } from '@playwright/test';
import { signInWithProject } from './support.ts';

async function openCollectedWork(page: Page): Promise<void> {
  await signInWithProject(page);
  await page.getByRole('link', { name: 'Tarefas' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Tarefas' })).toBeVisible();
  await page.getByRole('button', { name: 'Atualizar tarefas de Loja' }).click();
}

test('the cards of a project come from its queue skill and show as a board', async ({ page }) => {
  await openCollectedWork(page);
  await page.getByRole('radio', { name: 'Quadro' }).click();

  const ready = page.getByRole('list', { name: 'ready to start' });
  await expect(ready.getByRole('listitem')).toHaveCount(1);
  await expect(ready.getByRole('listitem')).toContainText('SHOP-3');
  await expect(ready.getByRole('listitem')).toContainText('Supplier screen');
  await expect(page.getByRole('list', { name: 'development' }).getByRole('listitem')).toContainText(
    'Supplier API',
  );
  await expect(page.getByRole('list', { name: 'backlog' }).getByRole('listitem')).toHaveCount(0);
});

test('the same cards read as a list, next to the open reviews', async ({ page }) => {
  await openCollectedWork(page);
  await page.getByRole('radio', { name: 'Lista' }).click();

  const cards = page.getByRole('table', { name: 'Tarefas de Loja' });
  await expect(cards.getByRole('row').filter({ hasText: 'SHOP-2' })).toContainText('development');
  await expect(cards.getByRole('link', { name: 'SHOP-3' })).toHaveAttribute(
    'href',
    'https://example.test/t/SHOP-3',
  );

  const reviews = page.getByRole('region', { name: 'Revisões abertas de Loja' });
  await expect(
    reviews.getByRole('listitem').filter({ hasText: 'feat: supplier form' }),
  ).toContainText('Rascunho');
  await expect(
    reviews.getByRole('listitem').filter({ hasText: 'fix: tax rounding' }),
  ).toContainText('Você revisa');
});

test('a card can be handed to an agent with its key and link already in the request', async ({
  page,
}) => {
  await openCollectedWork(page);
  await page.getByRole('radio', { name: 'Lista' }).click();
  await page.getByRole('button', { name: 'Pedir a um agente: SHOP-3' }).click();

  const dialog = page.getByRole('dialog', { name: 'Novo pedido' });
  await expect(dialog.getByLabel('Pedido', { exact: true })).toHaveValue(
    /SHOP-3 — Supplier screen\nhttps:\/\/example\.test\/t\/SHOP-3/,
  );
});
