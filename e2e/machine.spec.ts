import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { E2E_ORIGIN, E2E_PROJECTS } from '../playwright.config.ts';
import { removeFakeAnswers, openInsideAnEditor, signInWithProject } from './support.ts';

const ACCOUNT = 'Escritório';
const SCRIPTED_LOGIN_FILE = 'scripted-login';

interface AddedAccount {
  id: string;
  configDirectory: string;
}

async function addAccount(page: Page, label: string): Promise<AddedAccount> {
  const added = await page.request.post('/api/accounts', {
    data: { label },
    headers: { origin: E2E_ORIGIN },
  });
  return ((await added.json()) as { account: AddedAccount }).account;
}

async function removeAccount(page: Page, account: AddedAccount): Promise<void> {
  const removed = await page.request.delete(`/api/accounts/${account.id}`, {
    headers: { origin: E2E_ORIGIN },
  });
  expect(removed.status()).toBe(204);
}

async function openMachine(page: Page): Promise<void> {
  await signInWithProject(page);
  await page.getByRole('link', { name: 'Configuração desta máquina' }).click();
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

test('in a browser of its own, signing in shows the command, and Conferir reads who is in', async ({
  page,
}) => {
  await signInWithProject(page);
  const account = await addAccount(page, ACCOUNT);
  try {
    await openMachine(page);
    await openStep(page, 'Claude Code');
    await page.getByRole('button', { name: `Entrar na conta ${ACCOUNT} no terminal` }).click();
    const yours = page.getByRole('region', { name: 'Rode o comando num terminal' });
    await expect(yours.locator('pre')).toContainText(`CLAUDE_CONFIG_DIR=`);
    await expect(yours.locator('pre')).toContainText('claude');

    writeFileSync(join(account.configDirectory, SCRIPTED_LOGIN_FILE), '');
    await yours.getByRole('button', { name: 'Conferir' }).click();
    await expect(
      page.getByRole('list', { name: 'Contas' }).getByRole('listitem').filter({ hasText: ACCOUNT }),
    ).toContainText('p•••@home.test');
    await expect(
      page.getByRole('button', { name: `Entrar na conta ${ACCOUNT} no terminal` }),
    ).toBeHidden();
  } finally {
    await removeAccount(page, account);
  }
});

test('inside the editor, signing in posts only the id of the opening to the window around it', async ({
  page,
}) => {
  await signInWithProject(page);
  const account = await addAccount(page, ACCOUNT);
  const editor = await openInsideAnEditor(page, '/setup');
  try {
    const head = editor.screen
      .getByRole('region', { name: 'Claude Code', exact: true })
      .getByRole('button', { name: /^Claude Code/ });
    await expect(head).not.toContainText('Não conferido');
    if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click();
    await editor.screen
      .getByRole('button', { name: `Entrar na conta ${ACCOUNT} no terminal` })
      .click();
    const sent = editor.screen.getByRole('region', { name: 'Terminal aberto no VS Code' });
    await expect(sent).toBeVisible();
    await expect(sent).not.toContainText('CLAUDE_CONFIG_DIR');
    const messages = await editor.messages();
    expect(messages).toEqual([
      { type: 'crowd-control:open-terminal', terminalId: expect.any(String) },
    ]);
    const [{ terminalId }] = messages as [{ terminalId: string }];
    const fetched = (await (await page.request.get(`/api/terminals/${terminalId}`)).json()) as {
      command: string;
    };
    expect(fetched.command).toBe(`CLAUDE_CONFIG_DIR='${account.configDirectory}' claude`);
    expect(JSON.stringify(messages)).not.toContain('CLAUDE_CONFIG_DIR');
    await expect(sent.getByRole('button', { name: 'Conferir' })).toBeEnabled();
  } finally {
    await removeFakeAnswers(page);
    await removeAccount(page, account);
  }
});
