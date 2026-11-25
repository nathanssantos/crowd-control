import { expect, type Page, test } from '@playwright/test';
import { sendRequest, signInWithProject } from './support.ts';

async function openCard(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Tarefas' }).click();
  await page.getByRole('button', { name: 'Atualizar tarefas de Loja' }).click();
  await page.getByRole('link', { name: 'Supplier screen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Supplier screen' })).toBeVisible();
}

test('a card opens with its description, family, review, hours and the sessions that cite it', async ({
  page,
}) => {
  await signInWithProject(page);
  await sendRequest(page, 'Please look at SHOP-3', { parallel: true });
  await openCard(page);

  const description = page.getByRole('region', { name: 'Descrição' });
  await expect(description).toContainText('<b>No html is drawn.</b>');
  await expect(
    page.getByRole('region', { name: 'Pai e filhos' }).getByRole('link', { name: 'SHOP-1' }),
  ).toBeVisible();
  const code = page.getByRole('region', { name: 'Branch e revisão' });
  await expect(code.getByRole('link', { name: 'feat: supplier form' })).toHaveAttribute(
    'href',
    'https://example.test/shop/pull/12',
  );
  await expect(code).toContainText('Entrega registrada na revisão #12');
  await expect(page.getByRole('region', { name: 'Horas lançadas' })).toContainText(
    '2,25 h no total',
  );
  const sessions = page.getByRole('region', { name: 'Sessões que citam este card' });
  await expect(sessions).toContainText('Please look at SHOP-3');
  await sessions.getByRole('link').first().click();
  await expect(page).toHaveURL(/\/sessions\//);
});

test('the parent of a card opens its own page, with its children', async ({ page }) => {
  await signInWithProject(page);
  await openCard(page);
  await page
    .getByRole('region', { name: 'Pai e filhos' })
    .getByRole('link', { name: 'SHOP-1' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Supplier registry' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Filhos' }).getByRole('listitem')).toHaveCount(2);
  await page.getByRole('link', { name: 'Todas as tarefas' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Tarefas' })).toBeVisible();
});

test('the deliveries in flight are measured on a click, with what is missing in each', async ({
  page,
}) => {
  await signInWithProject(page);
  await page.getByRole('link', { name: 'Tarefas' }).click();
  await page.getByRole('button', { name: 'Medir entregas de Loja' }).click();

  const deliveries = page.getByRole('list', { name: 'Entregas em voo de Loja' });
  const draft = deliveries.getByRole('listitem').filter({ hasText: 'feat: supplier form' });
  await expect(draft).toContainText('Rascunho');
  await expect(draft).toContainText('Falta: motivo do rascunho nao registrado');
  await expect(draft).toContainText('atualizar com a base (3 commits atrás)');
  await expect(draft.getByRole('link', { name: 'feat: supplier form' })).toHaveAttribute(
    'href',
    'https://example.test/shop/pull/12',
  );
  await expect(
    deliveries.getByRole('listitem').filter({ hasText: 'nao consegui ler a revisao' }),
  ).toBeVisible();
  await draft.getByRole('link', { name: 'card SHOP-3' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Supplier screen' })).toBeVisible();
});
