import { expect, test } from '@playwright/test';
import { signIn } from './support.ts';

test('the alerts are turned off on their own screen, tested, and the choice survives a reload', async ({
  page,
}) => {
  await signIn(page);
  await page.getByRole('link', { name: 'Configurações' }).click();
  await expect(page).toHaveURL(/\/settings$/);
  const alerts = page.getByRole('checkbox', { name: 'Avisar quando um agente espera você' });
  await expect(alerts).toBeChecked();
  await alerts.click();
  await expect(alerts).not.toBeChecked();
  await page.reload();
  await expect(alerts).not.toBeChecked();
  await alerts.click();
  await expect(alerts).toBeChecked();

  await page.getByRole('button', { name: 'Testar aviso' }).click();
  await expect(page.getByText('Aviso enviado.')).toBeVisible();
});

test('the watch of the sources and the switch of accounts are saved from the screen', async ({
  page,
}) => {
  await signIn(page);
  await page.goto('/settings');
  const watch = page.getByRole('combobox', { name: 'Conferir as fontes sozinho' });
  await watch.click();
  await page.getByRole('option', { name: 'a cada hora' }).click();
  await expect(watch).toContainText('a cada hora');

  const automatic = page.getByRole('switch', { name: 'Trocar de conta sozinho' });
  const threshold = page.getByRole('combobox', { name: 'Trocar quando a sessão de 5 h passar de' });
  await expect(automatic).toBeChecked();
  await threshold.click();
  await page.getByRole('option', { name: '80%' }).click();
  await expect(threshold).toContainText('80%');
  await automatic.click();
  await expect(threshold).toBeDisabled();

  await page.reload();
  await expect(watch).toContainText('a cada hora');
  await expect(automatic).not.toBeChecked();
  await expect(threshold).toContainText('80%');

  await automatic.click();
  await expect(threshold).toBeEnabled();
  await threshold.click();
  await page.getByRole('option', { name: '90%' }).click();
  await watch.click();
  await page.getByRole('option', { name: 'a cada 10 min' }).click();
  await expect(watch).toContainText('a cada 10 min');
});

test('a feature turned off from the settings stays off after a reload, and turns back on', async ({
  page,
}) => {
  await signIn(page);
  await page.goto('/settings');
  const loops = page
    .getByRole('region', { name: 'Funções' })
    .getByRole('switch', { name: /^Loops/ });
  await expect(loops).toBeChecked();
  await loops.click();
  await expect(loops).not.toBeChecked();
  await page.reload();
  await expect(loops).not.toBeChecked();
  await loops.click();
  await expect(loops).toBeChecked();
});
