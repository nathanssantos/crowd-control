import { expect, test } from '@playwright/test';
import { sendRequest, signInWithProject } from './support.ts';

test('a conversation from the history continues in the panel with its past messages', async ({
  page,
}) => {
  await signInWithProject(page);
  await sendRequest(page, 'Primeiro pedido', { parallel: true });

  await page.getByRole('button', { name: 'Histórico de conversas' }).click();
  const history = page.getByRole('dialog', { name: 'Histórico de conversas' });
  await history.getByText('Release checks in parallel').click();
  await history.getByRole('radio', { name: /Criar uma cópia/ }).click();
  await history.getByRole('button', { name: 'Abrir no painel' }).click();

  await expect(page.getByText('Make the release checks run in parallel')).toBeVisible();
  await expect(page.getByText('The four checks now run side by side.')).toBeVisible();
});

test('the history can be searched by what was asked', async ({ page }) => {
  await signInWithProject(page);
  await sendRequest(page, 'Outro pedido', { parallel: true });

  await page.getByRole('button', { name: 'Histórico de conversas' }).click();
  const history = page.getByRole('dialog', { name: 'Histórico de conversas' });
  await history.getByLabel('Buscar conversa').fill('supplier');
  await expect(history.getByText('Supplier form')).toBeVisible();
  await expect(history.getByText('Release checks in parallel')).toBeHidden();
});
