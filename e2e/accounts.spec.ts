import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { signInWithProject } from './support.ts';

const SCRIPTED_LOGIN_FILE = 'scripted-login';
const ACCOUNT = 'Pessoal';

interface AccountView {
  id: string;
  label: string;
  configDirectory: string | null;
}

async function accountNamed(page: Page, label: string): Promise<AccountView> {
  const response = await page.request.get('/api/workspace');
  const workspace = (await response.json()) as { accounts: Record<string, AccountView> };
  const account = Object.values(workspace.accounts).find((candidate) => candidate.label === label);
  if (!account) throw new Error(`the account ${label} was not saved`);
  return account;
}

test('a second account is added on its own screen, signed in to, moved up and removed', async ({
  page,
}) => {
  await signInWithProject(page);
  await page.getByRole('link', { name: 'Contas do Claude' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Contas do Claude' })).toBeVisible();
  await expect(page).toHaveURL(/\/accounts$/);
  const order = page.getByRole('list', { name: 'Ordem de uso' });
  await expect(order.getByRole('listitem')).toHaveCount(1);
  await expect(order.getByRole('listitem').first()).toContainText('Conta desta máquina');

  await page.getByLabel('Nome da conta').fill(ACCOUNT);
  await page.getByRole('button', { name: 'Adicionar conta' }).click();
  await expect(page.getByRole('region', { name: `Como entrar na conta ${ACCOUNT}` })).toContainText(
    'CLAUDE_CONFIG_DIR=',
  );
  const added = order.getByRole('listitem').filter({ hasText: ACCOUNT });
  await page.getByRole('button', { name: `Conferir ${ACCOUNT}` }).click();
  await expect(added).toContainText('Ninguém entrou nesta conta ainda');

  const account = await accountNamed(page, ACCOUNT);
  writeFileSync(join(account.configDirectory ?? '', SCRIPTED_LOGIN_FILE), '');
  await page.getByRole('button', { name: `Conferir ${ACCOUNT}` }).click();
  await expect(added).toContainText('max');
  await expect(added).toContainText('p•••@home.test');
  await expect(page.getByRole('region', { name: `Como entrar na conta ${ACCOUNT}` })).toBeHidden();

  await page.getByRole('button', { name: `Subir ${ACCOUNT}` }).click();
  await expect(order.getByRole('listitem').first()).toContainText(ACCOUNT);
  await page.getByRole('button', { name: `Descer ${ACCOUNT}` }).click();
  await expect(order.getByRole('listitem').first()).toContainText('Conta desta máquina');

  await page.getByRole('button', { name: `Remover ${ACCOUNT}` }).click();
  await page
    .getByRole('dialog', { name: 'Remover a conta' })
    .getByRole('button', { name: 'Remover', exact: true })
    .click();
  await expect(order.getByRole('listitem')).toHaveCount(1);
});
