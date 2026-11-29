import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { E2E_DIRECTORY, E2E_ORIGIN } from '../playwright.config.ts';
import { signIn } from './support.ts';

const SHOTS = join(E2E_DIRECTORY, '..', 'shots', 'face');
const SMALL_CONTROL_PX = 32;
const SMALL_SWITCH_PX = 16;
const TAB = { width: 300, height: 560 };
const WINDOW = { width: 1280, height: 800 };
const CONTROLS =
  'button:not([role=switch]):not([role=radio]):not([role=checkbox]), [role=combobox], input:not([type=hidden]):not([type=checkbox]), [role=slider]';

interface Measured {
  name: string;
  height: number;
}

async function heightsIn(scope: Locator, selector: string): Promise<Measured[]> {
  return scope.locator(selector).evaluateAll((elements) =>
    elements
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      })
      .map((element) => {
        const target = element.getAttribute('role') === 'slider' ? element.parentElement : element;
        return {
          name:
            element.getAttribute('aria-label') ??
            (element instanceof HTMLInputElement ? element.labels?.[0]?.textContent : null) ??
            element.ownerDocument.getElementById(element.getAttribute('aria-labelledby') ?? '')
              ?.textContent ??
            element.textContent.trim().slice(0, 40),
          height: Math.round((target ?? element).getBoundingClientRect().height),
        };
      }),
  );
}

function report(where: string, measured: Measured[]): void {
  test.info().annotations.push({
    type: 'altura',
    description: `${where}: ${measured.map((item) => `${item.name}=${String(item.height)}`).join(', ')}`,
  });
}

async function call(page: Page, path: string, data: unknown): Promise<void> {
  const response = await page.request.post(`${E2E_ORIGIN}/api${path}`, {
    headers: { origin: E2E_ORIGIN },
    data,
  });
  expect(response.ok(), `${path}: ${String(response.status())}`).toBe(true);
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await call(page, '/settings', { assistant: { name: 'Case', voiceOn: true } });
  await call(page, '/assistant/mute', { muted: false });
});

test('every control of the face in the tab is small, the waiting items included, with the pointer inside', async ({
  page,
}) => {
  await page.setViewportSize(TAB);
  await page.goto('/assistant?theme=dark');
  await expect(page.getByRole('heading', { level: 1, name: 'Case' })).toBeAttached();
  await call(page, '/assistant/simulate', {
    kind: 'propose',
    summary: 'Mudar o modelo para o Opus',
    gateClass: 'authorize',
    setting: { key: 'model', before: 'sonnet', after: 'opus' },
  });
  const waiting = page.getByRole('region', { name: 'Esperando a sua autorização' });
  await expect(waiting).toBeVisible();
  await page.locator('main').hover();
  const measured = await heightsIn(page.locator('body'), CONTROLS);
  report('aba', measured);
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, 'sizes-tab.png') });
  expect(measured.length).toBeGreaterThan(0);
  for (const item of measured)
    expect.soft(item.height, item.name).toBeLessThanOrEqual(SMALL_CONTROL_PX);
  await waiting.getByRole('button', { name: 'Negar: Mudar o modelo para o Opus' }).click();
  await expect(waiting).toBeHidden();
});

test('every control of the face in the window is small, with the pointer inside', async ({
  page,
}) => {
  await page.setViewportSize(WINDOW);
  await page.goto('/assistant?surface=widget&theme=dark');
  await expect(page.getByRole('heading', { level: 1, name: 'Case' })).toBeAttached();
  await page.locator('main').hover();
  const measured = await heightsIn(page.locator('body'), CONTROLS);
  report('janela', measured);
  expect(measured.length).toBeGreaterThan(0);
  for (const item of measured)
    expect.soft(item.height, item.name).toBeLessThanOrEqual(SMALL_CONTROL_PX);
});

test('every control of the assistant settings is small', async ({ page }) => {
  await page.setViewportSize(WINDOW);
  await page.goto('/settings');
  const section = page.getByRole('region', { name: 'Assistente' });
  await expect(section).toBeVisible();
  const measured = await heightsIn(section, CONTROLS);
  const switches = await heightsIn(section, '[role=switch]');
  report('configurações', measured);
  mkdirSync(SHOTS, { recursive: true });
  await section.screenshot({ path: join(SHOTS, 'sizes-settings.png') });
  report('configurações, chaves', switches);
  expect(measured.length).toBeGreaterThan(0);
  for (const item of measured)
    expect.soft(item.height, item.name).toBeLessThanOrEqual(SMALL_CONTROL_PX);
  for (const item of switches)
    expect.soft(item.height, item.name).toBeLessThanOrEqual(SMALL_SWITCH_PX);
});
