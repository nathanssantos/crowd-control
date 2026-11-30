import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { AssistantAudioDevices, AssistantSnapshot } from '@crowd-control/protocol';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { E2E_DIRECTORY, E2E_ORIGIN } from '../playwright.config.ts';
import {
  expectNoHorizontalScroll,
  postToService,
  signIn,
  waitUntilAnimationsEnd,
} from './support.ts';

const NAME = 'Case';
const SHOTS = join(E2E_DIRECTORY, '..', 'shots', 'audio-devices');
const THEMED_WIDTHS = [
  [360, 'dark'],
  [768, 'dark'],
  [1280, 'dark'],
  [360, 'light'],
  [1280, 'light'],
] as const;
const HEIGHT = 820;
const AUTOMATIC = 'Automático (padrão do Mac)';
const BUILT_IN_MIC = { id: 'built-in-mic', name: 'MacBook Microphone' };
const DESK_MIC = { id: 'usb-mic', name: 'Desk Microphone' };
const SPEAKERS = { id: 'speakers', name: 'MacBook Speakers' };
const HEADPHONES = { id: 'headphones', name: 'Desk Headphones' };
const DESK: AssistantAudioDevices = {
  input: BUILT_IN_MIC,
  output: SPEAKERS,
  inputs: [BUILT_IN_MIC, DESK_MIC],
  outputs: [SPEAKERS, HEADPHONES],
};

test.describe.configure({ mode: 'serial' });

async function listDevices(page: Page, audioDevices: AssistantAudioDevices | null) {
  await postToService(page, '/assistant/simulate', { kind: 'audio_devices', audioDevices });
}

async function savedDevices(page: Page) {
  const response = await page.request.get(`${E2E_ORIGIN}/api/assistant`, {
    headers: { origin: E2E_ORIGIN },
  });
  const { settings } = (await response.json()) as AssistantSnapshot;
  return { input: settings.inputDevice, output: settings.outputDevice };
}

async function openVolume(page: Page, theme: 'dark' | 'light' = 'dark') {
  await page.goto(`/assistant?theme=${theme}`);
  await expect(page.getByRole('heading', { level: 1, name: NAME })).toBeVisible();
  await page.locator('main').hover();
  await page.getByRole('button', { name: 'Volume e voz' }).click();
  await expect(page.getByRole('slider', { name: 'Volume da voz' })).toBeVisible();
}

async function edgesOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (box === null) throw new Error('the element has no box');
  return { left: Math.round(box.x), right: Math.round(box.x + box.width) };
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await postToService(page, '/settings', {
    assistant: { name: NAME, inputDevice: null, outputDevice: null },
  });
  await listDevices(page, DESK);
});

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage();
  await signIn(page);
  await postToService(page, '/settings', { assistant: { inputDevice: null, outputDevice: null } });
  await listDevices(page, null);
  await page.close();
});

test('the volume panel offers the input and the output at every width, aligned with the speech rate', async ({
  page,
}) => {
  mkdirSync(SHOTS, { recursive: true });
  for (const [width, theme] of THEMED_WIDTHS) {
    await page.setViewportSize({ width, height: HEIGHT });
    await openVolume(page, theme);
    const input = page.getByRole('combobox', { name: 'Entrada' });
    const output = page.getByRole('combobox', { name: 'Saída' });
    await expect(input).toHaveText(AUTOMATIC);
    await expect(output).toHaveText(AUTOMATIC);
    const rateLabel = await edgesOf(page.getByText('Ritmo da fala', { exact: true }));
    const rateValue = await edgesOf(page.getByText('1,00×', { exact: true }));
    const inputLabel = await edgesOf(page.getByText('Entrada', { exact: true }));
    const inputEdges = await edgesOf(input);
    expect(inputLabel.left).toBe(rateLabel.left);
    expect(inputEdges.left).toBe(rateLabel.left);
    expect(inputEdges.right).toBe(rateValue.right);
    expect(await edgesOf(output)).toEqual(inputEdges);
    await expectNoHorizontalScroll(page);
    await waitUntilAnimationsEnd(page.locator('html'));
    await page.screenshot({ path: join(SHOTS, `panel-${String(width)}-${theme}.png`) });
  }
});

test('choosing a device keeps it for the assistant, and Automático goes back to the Mac default', async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: HEIGHT });
  await openVolume(page);
  await page.getByRole('combobox', { name: 'Entrada' }).click();
  await expect(page.getByRole('option')).toHaveText([AUTOMATIC, BUILT_IN_MIC.name, DESK_MIC.name]);
  await waitUntilAnimationsEnd(page.locator('html'));
  await page.screenshot({ path: join(SHOTS, 'input-options.png') });
  await page.getByRole('option', { name: DESK_MIC.name }).click();
  await expect.poll(() => savedDevices(page)).toEqual({ input: DESK_MIC, output: null });
  await expect(page.getByRole('combobox', { name: 'Entrada' })).toHaveText(DESK_MIC.name);
  await page.getByRole('combobox', { name: 'Saída' }).click();
  await page.getByRole('option', { name: HEADPHONES.name }).click();
  await expect.poll(() => savedDevices(page)).toEqual({ input: DESK_MIC, output: HEADPHONES });
  await page.getByRole('combobox', { name: 'Entrada' }).click();
  await page.getByRole('option', { name: AUTOMATIC }).click();
  await expect.poll(() => savedDevices(page)).toEqual({ input: null, output: HEADPHONES });
});

test('a chosen device that leaves is shown as unavailable until it comes back', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: HEIGHT });
  await postToService(page, '/settings', { assistant: { inputDevice: DESK_MIC } });
  await openVolume(page);
  const input = page.getByRole('combobox', { name: 'Entrada' });
  await expect(input).toHaveText(DESK_MIC.name);
  await listDevices(page, { ...DESK, inputs: [BUILT_IN_MIC] });
  await expect(input).toHaveText(`${DESK_MIC.name} (indisponível)`);
  await expectNoHorizontalScroll(page);
  await waitUntilAnimationsEnd(page.locator('html'));
  await page.screenshot({ path: join(SHOTS, 'unavailable-360.png') });
  await listDevices(page, DESK);
  await expect(input).toHaveText(DESK_MIC.name);
});
