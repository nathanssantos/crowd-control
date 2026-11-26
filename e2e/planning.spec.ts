import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { E2E_ORIGIN, E2E_PROJECT_NAME, E2E_PROJECTS } from '../playwright.config.ts';
import { signInWithProject } from './support.ts';

const PROJECT_CLAUDE = join(E2E_PROJECTS, E2E_PROJECT_NAME, '.claude');
const LOGGED_HOURS = join(PROJECT_CLAUDE, 'hours-logged.json');
const POSTED_HOURS = join(PROJECT_CLAUDE, 'hours-posted.json');
const DELETED_HOURS = join(PROJECT_CLAUDE, 'hours-deleted.json');

test('a card is planned for today with an estimate, and the plan is there after a reload', async ({
  page,
}) => {
  await signInWithProject(page);
  await page.getByRole('link', { name: 'Planejamento' }).click();
  await page.getByRole('button', { name: 'Atualizar fontes' }).click();
  await expect(page.getByRole('list', { name: 'Fontes' })).toContainText(
    'Loja: Board lido · Revisões lido',
  );
  const unplanned = page.getByRole('region', { name: 'A planejar' });
  await expect(unplanned.getByRole('link', { name: 'Supplier screen' })).toBeVisible();

  await page.getByRole('button', { name: 'Opções de SHOP-3' }).click();
  await page.getByRole('menuitem', { name: /^Hoje/ }).click();
  const today = page.getByRole('region', { name: /^Hoje/ });
  await expect(today.getByRole('link', { name: 'Supplier screen' })).toBeVisible();
  const estimate = today.getByLabel('Estimativa de SHOP-3, em horas');
  await estimate.fill('2');
  await estimate.press('Enter');
  await expect(today).toContainText('2 h restantes');

  await page.reload();
  const again = page.getByRole('region', { name: /^Hoje/ });
  await expect(again.getByRole('link', { name: 'Supplier screen' })).toBeVisible();
  await expect(again.getByLabel('Estimativa de SHOP-3, em horas')).toHaveValue('2');

  await again.getByRole('button', { name: 'Opções de SHOP-3' }).click();
  await page.getByRole('menuitem', { name: 'Tirar do plano' }).click();
  await expect(unplanned.getByRole('link', { name: 'Supplier screen' })).toBeVisible();
});

test('the summary for the meeting is plain text and the copy button puts it on the clipboard', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: E2E_ORIGIN });
  await signInWithProject(page);
  await page.getByRole('link', { name: 'Planejamento' }).click();
  await page.getByRole('button', { name: 'Resumo para a reunião' }).click();
  const dialog = page.getByRole('dialog', { name: 'Resumo para a reunião' });
  for (const part of ['O que andou', 'O que espera, e quem', 'O que trava', 'Rodando agora']) {
    await expect(dialog.getByRole('heading', { name: part })).toBeVisible();
  }
  await dialog.getByRole('button', { name: 'Copiar o resumo' }).click();
  await expect(dialog.getByText('Resumo copiado.')).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toMatch(/^Resumo desde .+\n\nO que andou\n- /);
});

test('hours are checked with the skill, logged only on the confirmation, and read back on the card', async ({
  page,
}) => {
  try {
    await signInWithProject(page);
    await page.getByRole('link', { name: 'Tarefas' }).click();
    await page.getByRole('button', { name: 'Atualizar tarefas de Loja' }).click();
    await page.getByRole('link', { name: 'Supplier screen' }).click();
    await page.getByRole('button', { name: 'Lançar horas' }).click();

    const dialog = page.getByRole('dialog', { name: 'Lançar horas em SHOP-3' });
    await expect(dialog.getByRole('combobox', { name: 'Card de horas' })).toContainText(
      'SHOP-3 - Supplier screen (o da entrega)',
    );
    await dialog.getByLabel('Horas', { exact: true }).fill('1,5');
    await dialog.getByLabel('O que foi feito').fill('Built the supplier form.');
    await dialog.getByRole('button', { name: 'Conferir' }).click();
    await expect(dialog).toContainText('Lançar 1,5 h no card SHOP-3 - Supplier screen?');
    await expect(dialog).toContainText('Form layout');
    expect(existsSync(POSTED_HOURS)).toBe(false);

    await dialog.getByRole('button', { name: 'Lançar 1,5 h' }).click();
    await expect(
      dialog.getByText('1,5 h lançadas no card SHOP-3 - Supplier screen.'),
    ).toBeVisible();
    expect(readFileSync(POSTED_HOURS, 'utf8').trim().split('\n')).toHaveLength(1);
    await dialog.getByRole('button', { name: 'Fechar' }).first().click();
    await expect(page.getByRole('region', { name: 'Horas lançadas' })).toContainText(
      '3,75 h no total',
    );
  } finally {
    rmSync(LOGGED_HOURS, { force: true });
    rmSync(POSTED_HOURS, { force: true });
  }
});

test('an entry logged from the card is deleted after its dry run and leaves the card', async ({
  page,
}) => {
  try {
    await signInWithProject(page);
    await page.getByRole('link', { name: 'Tarefas' }).click();
    await page.getByRole('button', { name: 'Atualizar tarefas de Loja' }).click();
    await page.getByRole('link', { name: 'Supplier screen' }).click();
    const hours = page.getByRole('region', { name: 'Horas lançadas' });
    await hours.getByRole('button', { name: 'Lançar horas' }).click();
    const dialog = page.getByRole('dialog', { name: 'Lançar horas em SHOP-3' });
    await dialog.getByLabel('Horas', { exact: true }).fill('1,5');
    await dialog.getByLabel('O que foi feito').fill('Built the supplier form.');
    await dialog.getByRole('button', { name: 'Conferir' }).click();
    await dialog.getByRole('button', { name: 'Lançar 1,5 h' }).click();
    await expect(
      dialog.getByText('1,5 h lançadas no card SHOP-3 - Supplier screen.'),
    ).toBeVisible();
    await dialog.getByRole('button', { name: 'Fechar' }).first().click();
    await expect(hours).toContainText('3,75 h no total');

    await hours
      .getByRole('button', { name: 'Apagar o lançamento de 25 de nov., 10:00 (1,5 h)' })
      .click();
    const confirmation = page.getByRole('dialog', { name: 'Apagar o lançamento' });
    await expect(confirmation).toContainText('Built the supplier form.');
    await expect(confirmation.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    expect(existsSync(DELETED_HOURS)).toBe(false);

    await confirmation.getByRole('button', { name: 'Apagar' }).click();
    await expect(confirmation).toBeHidden();
    await expect(hours).toContainText('2,25 h no total');
    await expect(hours).not.toContainText('Built the supplier form.');
    expect(JSON.parse(readFileSync(DELETED_HOURS, 'utf8'))).toEqual(['100']);
  } finally {
    rmSync(LOGGED_HOURS, { force: true });
    rmSync(POSTED_HOURS, { force: true });
    rmSync(DELETED_HOURS, { force: true });
  }
});

test('a request is read by a triage session that suggests the project, and the person confirms it', async ({
  page,
}) => {
  await signInWithProject(page);
  const registered = await page.request.post('/api/projects', {
    data: { path: join(E2E_PROJECTS, 'estoque'), name: 'Estoque' },
    headers: { origin: E2E_ORIGIN },
  });
  const { project } = (await registered.json()) as { project: { id: string } };
  try {
    await page.reload();
    await page
      .getByRole('button', { name: /^Novo pedido/ })
      .first()
      .click();
    const dialog = page.getByRole('dialog', { name: 'Novo pedido' });
    await dialog.getByLabel('Pedido', { exact: true }).fill('O relatório do estoque soma errado');
    await dialog.getByRole('combobox', { name: 'Projeto' }).click();
    await page.getByRole('option', { name: 'Loja' }).click();
    await dialog.getByRole('button', { name: 'Descobrir o destino' }).click();
    await expect(dialog.getByText('Sugestão: Estoque')).toBeVisible();
    await expect(dialog).toContainText('O pedido cita Estoque.');
    await expect(dialog.getByRole('combobox', { name: 'Projeto' })).toContainText('Loja');
    await dialog.getByRole('button', { name: 'Usar este projeto' }).click();
    await expect(dialog.getByRole('combobox', { name: 'Projeto' })).toContainText('Estoque');
    await expect(page).not.toHaveURL(/\/sessions\//);
  } finally {
    await page.request.delete(`/api/projects/${project.id}`, { headers: { origin: E2E_ORIGIN } });
  }
});
