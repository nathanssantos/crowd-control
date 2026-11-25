import { expect, test } from '@playwright/test';
import { signIn } from './support.ts';

test('without the entry link the panel explains how to get in', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Você ainda não entrou' })).toBeVisible();
});

test('a wrong token does not open the panel', async ({ page }) => {
  const response = await page.goto('/auth?token=not-the-token');
  expect(response?.status()).toBe(401);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Você ainda não entrou' })).toBeVisible();
});

test('the entry link opens the panel and offers the first steps only once', async ({ page }) => {
  await signIn(page);
  const firstSteps = page.getByRole('dialog', { name: 'Primeiros passos' });
  await expect(firstSteps).toBeVisible();
  await firstSteps.getByRole('button', { name: 'Agora não' }).click();
  await expect(page.getByRole('heading', { name: 'Precisa de você' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Precisa de você' })).toBeVisible();
  await expect(firstSteps).toBeHidden();
});

test('the api answers not signed in to a browser without the cookie', async ({ request }) => {
  const response = await request.get('/api/workspace');
  expect(response.status()).toBe(401);
});
