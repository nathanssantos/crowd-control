import { expect, test } from '@playwright/test';
import { E2E_PROJECT_NAME } from '../playwright.config.ts';
import { signIn, TINY_PNG } from './support.ts';

test('a request with a print reaches the project agent and is answered from the panel', async ({
  page,
}) => {
  await signIn(page);

  await page.getByRole('button', { name: 'Adicionar projeto' }).first().click();
  const addProject = page.getByRole('dialog', { name: 'Adicionar projeto' });
  await addProject.getByRole('button', { name: new RegExp(E2E_PROJECT_NAME) }).click();
  await addProject.getByRole('button', { name: 'Adicionar esta pasta' }).click();
  await expect(addProject).toBeHidden();

  await page
    .getByRole('button', { name: /^Novo pedido/ })
    .first()
    .click();
  const request = page.getByRole('dialog', { name: 'Novo pedido' });
  await request.getByLabel('Pedido', { exact: true }).fill('Termina isso aqui:');
  await request
    .locator('input[type="file"]')
    .setInputFiles({ name: 'print.png', mimeType: 'image/png', buffer: TINY_PNG });
  await expect(request.getByRole('list', { name: 'Anexos' }).getByRole('listitem')).toHaveCount(1);
  await request.getByRole('button', { name: 'Enviar' }).click();

  await expect(page).toHaveURL(/\/sessions\//);
  await expect(
    page.getByText('I received 1 image(s) with the request: Termina isso aqui:'),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Permitir', exact: true }).click();
  await page.getByRole('radio', { name: /2 hours/ }).click();
  await page.getByRole('button', { name: 'Responder', exact: true }).click();
  const closing = page.getByText('Done. The write was allowed and I will log 2 hours.');
  await expect(closing).toBeVisible();

  await page.getByRole('tab', { name: 'Passos' }).click();
  await expect(page.getByRole('tabpanel', { name: 'Passos' })).toContainText('Leave the draft');
  await page.getByRole('tab', { name: 'Agentes' }).click();
  await expect(page.getByRole('tabpanel', { name: 'Agentes' })).toContainText('checker');

  await page.reload();
  await expect(closing).toBeVisible();
});
