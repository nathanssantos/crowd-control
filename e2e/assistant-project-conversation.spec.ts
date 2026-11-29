import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { E2E_DIRECTORY, E2E_ORIGIN } from '../playwright.config.ts';
import { signIn } from './support.ts';

const NAME = 'Case';
const SHOTS = join(E2E_DIRECTORY, '..', 'shots', 'face');
const SETTLE_MS = 400;

test.describe.configure({ mode: 'serial' });

async function post(page: Page, path: string, data: unknown): Promise<void> {
  const response = await page.request.post(`${E2E_ORIGIN}/api${path}`, {
    headers: { origin: E2E_ORIGIN },
    data,
  });
  expect(response.ok(), `${path}: ${String(response.status())}`).toBe(true);
}

async function openFace(page: Page) {
  await page.goto('/assistant?theme=dark');
  await page.locator('main').hover();
  const choice = page.getByRole('combobox', { name: 'Conversa' });
  await expect(choice).toBeVisible();
  return choice;
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await post(page, '/settings', { assistant: { name: NAME } });
  await post(page, '/assistant/conversation', { sessionId: null });
});

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage();
  await signIn(page);
  await post(page, '/assistant/conversation', { sessionId: null });
  await page.close();
});

test('the Conversa control lists the project sessions by place, and a session open elsewhere cannot be typed into', async ({
  page,
}) => {
  const choice = await openFace(page);
  await choice.click();
  await expect(page.getByRole('group', { name: /abertas no VS Code$/ })).toContainText(
    'Conversa nova no projeto',
  );
  await expect(page.getByRole('group', { name: /abertas fora do VS Code$/ })).toContainText(
    'Revisar o PR 12',
  );
  await expect(page.getByRole('group', { name: /histórico$/ })).toContainText('Migração do banco');
  await page.waitForTimeout(SETTLE_MS);
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, 'project-conversations-list.png') });
  await page.getByRole('option', { name: /Revisar o PR 12/ }).click();
  await expect(page.getByRole('status')).toContainText('na conversa Revisar o PR 12 do projeto');
  await expect(page.getByText(/daqui não dá para digitar nela/)).toBeVisible();
});

test('a history session reopened with no VS Code window answering shows the command to run', async ({
  page,
}) => {
  const choice = await openFace(page);
  await choice.click();
  await page.getByRole('option', { name: /Migração do banco/ }).click();
  await expect(page.getByText(/Nenhuma janela do VS Code com a extensão respondeu/)).toBeVisible();
  await expect(page.getByText('claude --resume scripted-history')).toBeVisible();
});

test('a new project conversation opened in VS Code leaves the page as it was', async ({ page }) => {
  const choice = await openFace(page);
  await choice.click();
  await page.getByRole('option', { name: 'Conversa nova no projeto' }).click();
  await expect(page.getByRole('combobox', { name: 'Conversa' })).toContainText(
    'Conversa nova no projeto',
  );
  await expect(page.getByText(/Nenhuma janela do VS Code/)).toHaveCount(0);
});
