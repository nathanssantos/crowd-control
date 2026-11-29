import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { E2E_DIRECTORY, E2E_ORIGIN } from '../playwright.config.ts';
import { signIn } from './support.ts';

const NAME = 'Case';
const SHOTS = join(E2E_DIRECTORY, '..', 'shots', 'face');
const TAB = { width: 300, height: 560 };
const SETTLE_MS = 400;

test.describe.configure({ mode: 'serial' });

async function post(page: Page, path: string, data: unknown): Promise<void> {
  const response = await page.request.post(`${E2E_ORIGIN}/api${path}`, {
    headers: { origin: E2E_ORIGIN },
    data,
  });
  expect(response.ok(), `${path}: ${String(response.status())}`).toBe(true);
}

async function voiceSetting(page: Page): Promise<string> {
  const response = await page.request.get(`${E2E_ORIGIN}/api/assistant`, {
    headers: { origin: E2E_ORIGIN },
  });
  return ((await response.json()) as { settings: { voice: string } }).settings.voice;
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await post(page, '/settings', { assistant: { name: NAME, voice: 'pm_alex' } });
});

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage();
  await signIn(page);
  await post(page, '/settings', { assistant: { voice: 'pm_alex' } });
  await page.close();
});

test('in the tab, an installed voice is chosen from the list grouped by language', async ({
  page,
}) => {
  await page.setViewportSize(TAB);
  await page.goto('/assistant?theme=dark');
  await page.locator('main').hover();
  const choice = page.getByRole('combobox', { name: 'Voz: Alex' });
  await expect(choice).toBeVisible();
  await choice.click();
  await expect(page.getByRole('group', { name: 'Inglês (Reino Unido)' })).toBeVisible();
  await page.waitForTimeout(SETTLE_MS);
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, 'voices-tab-list.png') });
  await page.getByRole('option', { name: /Dora/ }).click();
  await expect.poll(() => voiceSetting(page)).toBe('pf_dora');
  await expect(page.getByRole('combobox', { name: 'Voz: Dora' })).toBeVisible();
});

test('in the settings, a voice not on disk is downloaded on choosing it and becomes the voice', async ({
  page,
}) => {
  await page.goto('/settings');
  const assistant = page.getByRole('region', { name: 'Assistente' });
  await assistant.getByRole('combobox', { name: 'Voz: Alex' }).click();
  await expect(page.getByRole('option', { name: /Emma/ })).toContainText('baixar 0,5 MB');
  await page.getByRole('option', { name: /Emma/ }).click();
  await expect.poll(() => voiceSetting(page)).toBe('bf_emma');
  await assistant.getByRole('combobox', { name: 'Voz: Emma' }).click();
  await expect(page.getByRole('option', { name: /Emma/ })).not.toContainText('baixar');
  await page.keyboard.press('Escape');
  await expect(assistant.getByText(/Os textos da tela continuam em português/)).toBeVisible();
  mkdirSync(SHOTS, { recursive: true });
  await assistant.screenshot({ path: join(SHOTS, 'voices-settings.png') });
});

test('a download refused by the certificate says to check the VPN, and the voice stays', async ({
  page,
}) => {
  await page.goto('/settings');
  const assistant = page.getByRole('region', { name: 'Assistente' });
  await assistant.getByRole('combobox', { name: 'Voz: Alex' }).click();
  await page.getByRole('option', { name: /Lily/ }).click();
  await expect(assistant.getByRole('alert')).toContainText('Confira se a VPN está ligada');
  expect(await voiceSetting(page)).toBe('pm_alex');
});
