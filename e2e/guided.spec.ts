import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { E2E_ORIGIN, E2E_PROJECT_NAME, E2E_PROJECTS } from '../playwright.config.ts';
import { signInWithProject } from './support.ts';

const CLAUDE = join(E2E_PROJECTS, E2E_PROJECT_NAME, '.claude');
const PANEL_FILE = join(CLAUDE, 'crowd-control.json');

test.afterEach(async ({ page }) => {
  rmSync(PANEL_FILE, { force: true });
  await page.request.post('/api/settings', {
    data: { interfaceMode: 'full' },
    headers: { origin: E2E_ORIGIN },
  });
});

test('a person who does not program asks by form and follows the work in plain words to the end', async ({
  page,
}) => {
  mkdirSync(CLAUDE, { recursive: true });
  writeFileSync(
    PANEL_FILE,
    JSON.stringify({
      actions: [
        {
          label: 'Lançar horas',
          icon: 'time',
          request: 'Lança as horas do card {key}',
          to: 'new_session',
        },
      ],
    }),
  );
  await signInWithProject(page);
  await page.getByRole('button', { name: 'Configurações' }).click();
  await page.getByRole('checkbox', { name: /^Modo guiado/ }).click();
  await page.keyboard.press('Escape');

  await page
    .getByRole('button', { name: /^Novo pedido/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'Novo pedido' });
  await dialog.getByRole('button', { name: 'Lançar horas' }).click();
  await dialog.getByRole('textbox', { name: /Chave do card/ }).fill('LOJA-27');
  await expect(dialog.getByLabel('O que vai para o agente')).toHaveText(
    'Lança as horas do card LOJA-27',
  );
  await dialog.getByRole('button', { name: 'Enviar pedido' }).click();
  await expect(page).toHaveURL(/\/sessions\//);

  const conversation = page.getByRole('region', { name: 'Conversa' });
  await expect(
    page.getByText('O agente vai criar ou substituir o arquivo notes.txt.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Sim, pode' }).click();
  await page.getByRole('radio', { name: /2 hours/ }).click();
  await page.getByRole('button', { name: 'Responder', exact: true }).click();
  await expect(
    conversation.getByText('Done. The write was allowed and I will log 2 hours.'),
  ).toBeVisible();
  await expect(conversation).toContainText('O agente');
  await expect(conversation).toContainText('Pronto');
  await expect(conversation).not.toContainText('Turno concluído');
  await expect(conversation).not.toContainText('notes.txt');
  await expect(page.getByRole('combobox', { name: 'Modo de permissão' })).toHaveCount(0);
});
