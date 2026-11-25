import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { E2E_ORIGIN } from '../playwright.config.ts';
import { sendRequest, signInWithProject } from './support.ts';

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

test('a second account is added, signed in to, and takes over when the first reaches its limit', async ({
  page,
}) => {
  await signInWithProject(page);
  await page.getByRole('button', { name: 'Configurações' }).click();
  await page.getByRole('button', { name: 'Contas do Claude' }).click();
  const accounts = page.getByRole('dialog', { name: 'Contas do Claude' });
  const order = accounts.getByRole('list', { name: 'Ordem de uso' });
  await expect(order.getByRole('listitem')).toHaveCount(1);
  await expect(order.getByRole('listitem').first()).toContainText('Conta desta máquina');

  await accounts.getByLabel('Nome da conta').fill(ACCOUNT);
  await accounts.getByRole('button', { name: 'Adicionar conta' }).click();
  await expect(
    accounts.getByRole('region', { name: `Como entrar na conta ${ACCOUNT}` }),
  ).toContainText('CLAUDE_CONFIG_DIR=');
  const added = order.getByRole('listitem').filter({ hasText: ACCOUNT });
  await accounts.getByRole('button', { name: `Conferir ${ACCOUNT}` }).click();
  await expect(added).toContainText('Ninguém entrou nesta conta ainda');

  const account = await accountNamed(page, ACCOUNT);
  writeFileSync(join(account.configDirectory ?? '', SCRIPTED_LOGIN_FILE), '');
  await accounts.getByRole('button', { name: `Conferir ${ACCOUNT}` }).click();
  await expect(added).toContainText('max');
  await expect(added).toContainText('p•••@home.test');
  await page.keyboard.press('Escape');

  await sendRequest(page, 'Work until the limit', { parallel: true });
  await expect(
    page.getByText('Continuing on the other account. Nothing was left to do.'),
  ).toBeVisible();
  await expect(
    page.getByText(new RegExp(`passou esta sessão para a conta ${ACCOUNT}`)),
  ).toBeVisible();
  await expect(page.getByText(/atingiu o limite da sessão/)).toBeVisible();

  const removed = await page.request.delete(`/api/accounts/${account.id}`, {
    headers: { origin: E2E_ORIGIN },
  });
  expect(removed.status()).toBe(204);
});
