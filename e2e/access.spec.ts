import { expect, test } from '@playwright/test';
import { signIn } from './support.ts';

test('without the entry link the screens explain how to get in', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Você ainda não entrou' })).toBeVisible();
});

test('a wrong token does not open the screens', async ({ page }) => {
  const response = await page.goto('/auth?token=not-the-token');
  expect(response?.status()).toBe(401);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Você ainda não entrou' })).toBeVisible();
});

test('the entry link opens the list of screens, with nothing of the old panel around it', async ({
  page,
}) => {
  await signIn(page);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Telas do Crowd Control' }),
  ).toBeVisible();
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Novo pedido/ })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Precisa de você' })).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('the theme in the address wins over the one remembered, on any screen', async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('crowd-control:theme', 'dark');
  });
  await signIn(page);
  await page.goto('/settings?theme=light');
  await expect(page.getByRole('heading', { level: 1, name: 'Configurações' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.goto('/accounts?theme=dark');
  await expect(page.getByRole('heading', { level: 1, name: 'Contas do Claude' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.goto('/accounts');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('the api answers not signed in to a browser without the cookie', async ({ request }) => {
  const response = await request.get('/api/workspace');
  expect(response.status()).toBe(401);
});
