import { expect, test } from '@playwright/test';
import { sendRequest, signInWithProject } from './support.ts';

test('the bell turns the alerts off and the choice survives a reload', async ({ page }) => {
  await signInWithProject(page);
  const bell = page.getByRole('button', { name: 'Avisos sonoros e notificações' });
  await expect(bell).toHaveAttribute('aria-pressed', 'true');

  await bell.click();
  await expect(bell).toHaveAttribute('aria-pressed', 'false');
  await page.reload();
  await expect(bell).toHaveAttribute('aria-pressed', 'false');

  await bell.click();
  await expect(bell).toHaveAttribute('aria-pressed', 'true');
});

test('with the automatic mode as the default, a new session starts in it', async ({ page }) => {
  await signInWithProject(page);
  await page.getByRole('button', { name: 'Configurações' }).click();
  await page.getByRole('combobox', { name: 'Modo padrão dos agentes' }).click();
  await page.getByRole('option', { name: /Automático/ }).click();
  await page.keyboard.press('Escape');

  await sendRequest(page, 'Pedido no automático', { parallel: true });
  await expect(page.getByRole('combobox', { name: 'Modo de permissão' })).toContainText(
    'Automático',
  );

  await page.getByRole('button', { name: 'Configurações' }).click();
  await page.getByRole('combobox', { name: 'Modo padrão dos agentes' }).click();
  await page.getByRole('option', { name: /Perguntar antes de agir/ }).click();
});

test('the tab title counts what waits for the person', async ({ page }) => {
  await signInWithProject(page);
  await sendRequest(page, 'Pedido com pendência', { parallel: true });
  await expect(page.getByRole('button', { name: 'Permitir', exact: true })).toBeVisible();
  await expect(page).toHaveTitle(/^\(\d+\) /);
});
