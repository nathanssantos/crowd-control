import { expect, test } from '@playwright/test';
import { pendingCount, sendRequest, signInWithProject } from './support.ts';

test('denying a permission and skipping a question lets the agent finish without them', async ({
  page,
}) => {
  await signInWithProject(page);
  await sendRequest(page, 'Termina isso aqui', { parallel: true });

  await page.getByRole('button', { name: 'Negar', exact: true }).click();
  await page.getByLabel('Motivo (opcional)').fill('Espera a release.');
  await page.getByRole('button', { name: 'Confirmar que nega' }).click();

  await page.getByRole('button', { name: 'Não responder' }).click();
  await expect(
    page.getByText('Done. The write was declined and I will log nothing.'),
  ).toBeVisible();
});

test('a pending question shows on the home screen and can be answered there', async ({ page }) => {
  await signInWithProject(page);
  await sendRequest(page, 'Outra tarefa', { parallel: true });
  await page.getByRole('button', { name: 'Permitir', exact: true }).click();
  await expect(page.getByRole('radio', { name: /1 hour/ })).toBeVisible();

  await page.getByRole('link', { name: 'Início' }).click();
  const attention = page.getByRole('region', { name: 'Precisa de você' });
  const before = await pendingCount(page);
  await attention
    .getByRole('radio', { name: /1 hour/ })
    .last()
    .click();
  await attention.getByRole('button', { name: 'Responder', exact: true }).last().click();
  await expect.poll(() => pendingCount(page)).toBe(before - 1);
});
