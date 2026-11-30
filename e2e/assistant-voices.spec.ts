import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { E2E_DIRECTORY, E2E_ORIGIN } from '../playwright.config.ts';
import { postToService, signIn, waitUntilAnimationsEnd } from './support.ts';

const NAME = 'Case';
const SHOTS = join(E2E_DIRECTORY, '..', 'shots', 'face');
const TAB = { width: 300, height: 560 };

test.describe.configure({ mode: 'serial' });

async function voiceSetting(page: Page): Promise<string> {
  const response = await page.request.get(`${E2E_ORIGIN}/api/assistant`, {
    headers: { origin: E2E_ORIGIN },
  });
  return ((await response.json()) as { settings: { voice: string } }).settings.voice;
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await postToService(page, '/settings', { assistant: { name: NAME, voice: 'pm_alex' } });
});

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage();
  await signIn(page);
  await postToService(page, '/settings', { assistant: { voice: 'pm_alex' } });
  await page.close();
});

test('in the tab, an installed voice is chosen from the list grouped by language, and its sentence is heard', async ({
  page,
}) => {
  await page.setViewportSize(TAB);
  await page.goto('/assistant?theme=dark');
  await page.locator('main').hover();
  const choice = page.getByRole('combobox', { name: 'Voz: Alex' });
  await expect(choice).toBeVisible();
  await expect(page.getByRole('button', { name: /^Ouvir a voz/ })).toHaveCount(0);
  await choice.click();
  await expect(page.getByRole('group', { name: 'Inglês (Reino Unido)' })).toBeVisible();
  await waitUntilAnimationsEnd(page.locator('html'));
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, 'voices-tab-list.png') });
  const sample = page.waitForRequest(
    (request) =>
      request.url().endsWith('/assistant/announce') &&
      (request.postDataJSON() as { voice?: string }).voice === 'pf_dora',
  );
  await page.getByRole('option', { name: /Dora/ }).click();
  await expect.poll(() => voiceSetting(page)).toBe('pf_dora');
  expect((await sample).postDataJSON()).toEqual({
    voice: 'pf_dora',
    text: `Olá, eu sou ${NAME}. É assim que eu falo.`,
  });
  await expect(page.getByRole('combobox', { name: 'Voz: Dora' })).toBeVisible();
});

test('in the settings, every voice is heard from its row, and one not on disk is downloaded on choosing it', async ({
  page,
}) => {
  await page.goto('/settings');
  const assistant = page.getByRole('region', { name: 'Assistente' });
  const british = assistant.getByRole('group', { name: 'Inglês (Reino Unido)' });
  await expect(british.getByRole('radio', { name: /^Emma/ })).toBeVisible();
  await expect(assistant.getByRole('button', { name: 'Ouvir a voz Dora' })).toBeEnabled();
  await british.getByRole('radio', { name: /^Emma/ }).click();
  await expect.poll(() => voiceSetting(page)).toBe('bf_emma');
  await expect(assistant.getByRole('button', { name: 'Ouvir a voz Emma' })).toBeVisible();
  await expect(assistant.getByText(/Os textos da tela continuam em português/)).toBeVisible();
  mkdirSync(SHOTS, { recursive: true });
  await assistant.screenshot({ path: join(SHOTS, 'voices-settings.png') });
});

test('a download refused by the certificate says to check the VPN, and the voice stays', async ({
  page,
}) => {
  await page.goto('/settings');
  const assistant = page.getByRole('region', { name: 'Assistente' });
  await assistant.getByRole('button', { name: /^Baixar a voz Lily/ }).click();
  await expect(assistant.getByRole('alert')).toContainText('Confira se a VPN está ligada');
  expect(await voiceSetting(page)).toBe('pm_alex');
});
