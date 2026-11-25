import { expect, test } from '@playwright/test';
import { pendingCount, signInWithProject } from './support.ts';

test('what the reviews, the cards and the loops ask from the person shows in the same list as the agents', async ({
  page,
}) => {
  await signInWithProject(page);
  await page.getByRole('link', { name: 'Início' }).click();
  await page.getByRole('button', { name: 'Conferir as fontes agora' }).click();

  const waiting = page.getByRole('region', { name: 'Precisa de você' });
  const item = (reference: string) => waiting.getByRole('listitem').filter({ hasText: reference });
  await expect(item('#12')).toContainText('2 threads abertas');
  await expect(item('#12')).toContainText('feat: supplier form');
  await expect(item('#9')).toContainText('Revisão pedida a você');
  await expect(item('SHOP-5')).toContainText('Card rejeitado');
  await expect(item('SHOP-2')).toContainText('Card atrás do código');
  await expect(item('epic-9')).toContainText('Loop pausado');
  await expect(item('epic-9')).toContainText('Which centre?');
  await expect(item('#12').getByRole('link', { name: 'Abrir na origem' })).toHaveAttribute(
    'href',
    'https://example.test/shop/pull/12',
  );

  const total = await pendingCount(page);
  expect(total).toBeGreaterThanOrEqual(5);
  await expect(
    page
      .getByRole('banner')
      .getByRole('button', { name: `${String(total)} pendências esperam você` }),
  ).toBeVisible();

  await item('#9').getByRole('button', { name: 'Dar como resolvida: #9' }).click();
  await expect(item('#9')).toHaveCount(0);
  await expect(
    page
      .getByRole('banner')
      .getByRole('button', { name: `${String(total - 1)} pendências esperam você` }),
  ).toBeVisible();
  await waiting.getByRole('button', { name: '1 resolvida' }).click();
  await waiting.getByRole('button', { name: 'Trazer de volta: #9' }).click();
  await expect(item('#9')).toContainText('Revisão pedida a você');

  await waiting.getByRole('button', { name: 'Pedir a um agente: #12' }).click();
  const request = page
    .getByRole('dialog', { name: 'Novo pedido' })
    .getByLabel('Pedido', { exact: true });
  await expect(request).toHaveValue(/https:\/\/example\.test\/shop\/pull\/12/);
});
