import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { E2E_ORIGIN, E2E_PROJECTS } from '../playwright.config.ts';
import { signInWithProject } from './support.ts';

const ACCOUNT = 'Escritório';

async function openMachine(page: Page): Promise<void> {
  await signInWithProject(page);
  await page.getByRole('button', { name: 'Configurações' }).click();
  await page.getByRole('link', { name: 'Configuração da máquina' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Configuração desta máquina' }),
  ).toBeVisible();
  await expect(page.getByRole('dialog')).toBeHidden();
}

async function openStep(page: Page, name: string): Promise<void> {
  const head = page
    .getByRole('region', { name, exact: true })
    .getByRole('button', { name: new RegExp(`^${name}`) });
  await expect(head).not.toContainText('Não conferido');
  if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click();
}

test('the machine wizard finds Claude Code, the projects and the python', async ({ page }) => {
  await openMachine(page);
  await openStep(page, 'Claude Code');
  await expect(page.getByText('Claude Code 9.9.9')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Contas' })).toContainText('Conta desta máquina');

  await openStep(page, 'Projetos');
  await expect(page.getByText(E2E_PROJECTS, { exact: true })).toBeVisible();
  await expect(page.getByRole('list', { name: /Projetos com as skills do time/ })).toContainText(
    'loja',
  );
  await page.getByRole('link', { name: 'Configurar Loja' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Configuração de Loja' })).toBeVisible();
});

test('the python of the skills is the one the person picks', async ({ page }) => {
  await openMachine(page);
  await openStep(page, 'Python das skills');
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(1);
  const picked = page.getByRole('radio').first();
  await picked.click();
  await expect(picked).toBeChecked();
});

test('the projects folder is where the panel starts looking', async ({ page }) => {
  await openMachine(page);
  await openStep(page, 'Projetos');
  await page.getByRole('button', { name: 'Trocar a pasta' }).click();
  const dialog = page.getByRole('dialog', { name: 'Escolher a pasta dos projetos' });
  await dialog.getByRole('button', { name: 'estoque' }).click();
  await expect(dialog.getByText('estoque')).toBeVisible();
  await dialog.getByRole('button', { name: 'Usar esta pasta' }).click();
  await expect(page.getByText(join(E2E_PROJECTS, 'estoque'), { exact: true })).toBeVisible();

  const back = await page.request.post('/api/machine/projects-folder', {
    data: { path: E2E_PROJECTS },
    headers: { origin: E2E_ORIGIN },
  });
  expect(back.ok()).toBe(true);
});

test('an account is signed in from the terminal of the panel, with a click', async ({ page }) => {
  await signInWithProject(page);
  const added = await page.request.post('/api/accounts', {
    data: { label: ACCOUNT },
    headers: { origin: E2E_ORIGIN },
  });
  const { account } = (await added.json()) as { account: { id: string; configDirectory: string } };

  await openMachine(page);
  await openStep(page, 'Claude Code');
  await page.getByRole('button', { name: `Entrar na conta ${ACCOUNT} no terminal` }).click();
  await expect(page.getByText('fake claude in').first()).toBeVisible();
  await expect(page.getByText('Terminou sem erro')).toBeVisible();

  await page.getByRole('tab', { name: 'Passos' }).click();
  await expect(
    page.getByRole('list', { name: 'Contas' }).getByRole('listitem').filter({ hasText: ACCOUNT }),
  ).toContainText('p•••@home.test');
  await expect(page.getByRole('button', { name: `Entrar na conta ${ACCOUNT}` })).toBeHidden();

  const removed = await page.request.delete(`/api/accounts/${account.id}`, {
    headers: { origin: E2E_ORIGIN },
  });
  expect(removed.status()).toBe(204);
});
