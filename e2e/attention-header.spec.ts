import { expect, test } from '@playwright/test';
import { pendingCount, sendRequest, signInWithProject } from './support.ts';

function headerText(count: number): RegExp {
  if (count === 0) return /Nada espera você/;
  return count === 1
    ? /1 pendência espera você/
    : new RegExp(`${String(count)} pendências esperam você`);
}

test('what waits for the person shows in the header on the agent screen and leaves when answered', async ({
  page,
}) => {
  await signInWithProject(page);
  const before = await pendingCount(page);
  const header = page.getByRole('banner');

  await sendRequest(page, 'Pedido que vai perguntar', { parallel: true });
  await expect(page.getByRole('button', { name: 'Permitir', exact: true })).toBeVisible();
  await expect(header.getByText(headerText(before + 1))).toBeVisible();

  await page.getByRole('button', { name: 'Permitir', exact: true }).click();
  await expect(page.getByRole('radio', { name: /1 hour/ })).toBeVisible();
  await expect(header.getByText(headerText(before + 1))).toBeVisible();

  await page.getByRole('radio', { name: /1 hour/ }).click();
  await page.getByRole('button', { name: 'Responder', exact: true }).click();
  await expect(header.getByText(headerText(before))).toBeVisible();
});

test('the header leads to what waits, from any screen', async ({ page }) => {
  await signInWithProject(page);
  await sendRequest(page, 'Outro pedido que vai perguntar', { parallel: true });
  await expect(page.getByRole('button', { name: 'Permitir', exact: true })).toBeVisible();
  const sessionUrl = page.url();

  await page.getByRole('link', { name: 'Início' }).click();
  const header = page.getByRole('banner');
  await header.getByRole('button', { name: /pendências? esperam? você/ }).click();
  const inbox = page.getByRole('dialog', { name: 'Precisa de você' });
  await inbox.getByRole('link', { name: /Outro pedido que vai perguntar/ }).click();

  await expect(page).toHaveURL(sessionUrl);
  await expect(page.getByRole('button', { name: 'Permitir', exact: true })).toBeVisible();
});
