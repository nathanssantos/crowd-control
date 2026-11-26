import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { E2E_ORIGIN, E2E_PROJECTS } from '../playwright.config.ts';
import { signIn } from './support.ts';

const GUARDED = join(E2E_PROJECTS, 'estoque');
const DENIED_WRITE = 'Write(notes.txt)';

let registeredId: string | null = null;

test.afterEach(async ({ page }) => {
  if (registeredId === null) return;
  await page.request.delete(`/api/projects/${registeredId}`, { headers: { origin: E2E_ORIGIN } });
  registeredId = null;
});

test('a project that denies a write never asks for it, starts in its own mode and shows its policy', async ({
  page,
}) => {
  mkdirSync(join(GUARDED, '.claude'), { recursive: true });
  writeFileSync(
    join(GUARDED, '.claude', 'crowd-control.json'),
    JSON.stringify({ permissions: { initialMode: 'plan', deny: [DENIED_WRITE] } }),
  );
  await signIn(page);
  const registered = await page.request.post('/api/projects', {
    data: { path: GUARDED, name: 'Estoque' },
    headers: { origin: E2E_ORIGIN },
  });
  expect(registered.ok()).toBe(true);
  registeredId = ((await registered.json()) as { project: { id: string } }).project.id;
  await page.reload();

  await page
    .getByRole('button', { name: /^Novo pedido/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'Novo pedido' });
  await dialog.getByLabel('Pedido', { exact: true }).fill('Termina isso aqui');
  await dialog.getByRole('combobox', { name: 'Projeto' }).click();
  await page.getByRole('option', { name: 'Estoque' }).click();
  await dialog.getByRole('button', { name: 'Enviar' }).click();
  await expect(page).toHaveURL(/\/sessions\//);

  await expect(page.getByRole('combobox', { name: 'Modo de permissão' })).toContainText(
    'Só planejar',
  );
  await page.getByRole('radio', { name: /2 hours/ }).click();
  await page.getByRole('button', { name: 'Responder', exact: true }).click();
  await expect(
    page.getByText('Done. The write was declined and I will log 2 hours.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Permitir', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: /^2 ações 1 falhou/ }).click();
  await page.getByRole('button', { name: /notes\.txt/ }).click();
  await expect(page.getByRole('region', { name: 'Conversa' })).toContainText(
    `denied by the project rule ${DENIED_WRITE}`,
  );

  await page.getByRole('button', { name: 'Opções de Estoque' }).click();
  await page.getByRole('menuitem', { name: 'Configuração' }).click();
  const policy = page.getByRole('region', { name: 'Política de permissão' });
  await expect(policy).toContainText('Só planejar');
  await expect(policy.getByRole('listitem')).toHaveText([DENIED_WRITE]);
});
