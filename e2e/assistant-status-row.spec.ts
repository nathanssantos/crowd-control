import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { E2E_DIRECTORY, E2E_ORIGIN } from '../playwright.config.ts';
import { signIn } from './support.ts';

const NAME = 'Case';
const SHOTS = join(E2E_DIRECTORY, '..', 'shots', 'face');
const TAB = { width: 300, height: 560 };
const WINDOW = { width: 1280, height: 800 };
const CIRCLE = { width: 168, height: 168 };
const BACKDROPS = { dark: '#0b0d12', light: '#f4f1ea' } as const;
const THEMES = ['dark', 'light'] as const;
const SETTLE_MS = 400;

test.describe.configure({ mode: 'serial' });

async function call(page: Page, path: string, data: unknown): Promise<void> {
  const response = await page.request.post(`${E2E_ORIGIN}/api${path}`, {
    headers: { origin: E2E_ORIGIN },
    data,
  });
  expect(response.ok(), `${path}: ${String(response.status())}`).toBe(true);
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await call(page, '/settings', { assistant: { name: NAME, autonomy: 'manual' } });
  await call(page, '/assistant/mute', { muted: false });
});

interface Layout {
  statusWidth: number;
  statusText: string;
  faceTop: number;
  contentTop: number;
  faceBottom: number;
  talkTop: number;
}

async function layoutOf(page: Page): Promise<Layout> {
  return page.evaluate(() => {
    const status = document.querySelector('[role="status"][data-status-text]');
    const face = document.querySelector('[data-face]');
    const content = face?.parentElement;
    const talk = document.querySelector('button[aria-label="Falar"]');
    if (!status || !face || !content || !talk) throw new Error('face not drawn');
    const padding = Number.parseFloat(getComputedStyle(content).paddingTop);
    return {
      statusWidth: status.getBoundingClientRect().width,
      statusText: status.textContent,
      faceTop: face.getBoundingClientRect().top,
      contentTop: content.getBoundingClientRect().top + padding,
      faceBottom: face.getBoundingClientRect().bottom,
      talkTop: talk.getBoundingClientRect().top,
    };
  });
}

async function openTab(page: Page, statusText: 'shown' | 'hidden', theme: 'dark' | 'light') {
  await page.goto(`/assistant?theme=${theme}&statusText=${statusText}`);
  await expect(page.getByRole('heading', { level: 1, name: NAME })).toBeAttached();
  await expect(page.getByRole('status')).toContainText('Pronto');
}

test('with the status shown, the tab shows the state above the face', async ({ page }) => {
  await page.setViewportSize(TAB);
  await openTab(page, 'shown', 'dark');
  const layout = await layoutOf(page);
  await expect(page.getByRole('status')).toBeVisible();
  expect(layout.statusWidth).toBeGreaterThan(1);
  expect(layout.faceTop).toBeGreaterThan(layout.contentTop + 1);
});

test('with the status hidden, no state is drawn, the face starts at the top, and the region still announces', async ({
  page,
}) => {
  await page.setViewportSize(TAB);
  await openTab(page, 'shown', 'dark');
  const shown = await layoutOf(page);
  await openTab(page, 'hidden', 'dark');
  const hidden = await layoutOf(page);
  expect(hidden.statusWidth).toBeLessThanOrEqual(1);
  expect(Math.abs(hidden.faceTop - hidden.contentTop)).toBeLessThanOrEqual(1);
  expect(Math.abs(hidden.faceBottom - shown.faceBottom)).toBeLessThanOrEqual(1);
  expect(Math.abs(hidden.talkTop - shown.talkTop)).toBeLessThanOrEqual(1);
  await expect(page.locator('[data-mode-mark]')).toBeVisible();
  await expect(page.getByRole('status')).toHaveAttribute('aria-live', 'polite');
  await call(page, '/assistant/talk', { action: 'tap' });
  await expect(page.getByRole('status')).toContainText('Ouvindo');
  await call(page, '/assistant/mute', { muted: true });
  await call(page, '/assistant/mute', { muted: false });
});

test('with the status hidden, the window and the full screen start with the face too', async ({
  page,
}) => {
  await page.setViewportSize(WINDOW);
  await page.goto('/assistant?surface=widget&theme=dark&statusText=hidden');
  await expect(page.getByRole('status')).toContainText('Pronto');
  const layout = await layoutOf(page);
  expect(layout.statusWidth).toBeLessThanOrEqual(1);
  expect(Math.abs(layout.faceTop - layout.contentTop)).toBeLessThanOrEqual(1);
});

test('with the status hidden, the circle keeps the line in its center and the mode mark in its place', async ({
  page,
}) => {
  await page.setViewportSize(CIRCLE);
  await page.goto('/assistant?surface=widget&theme=dark&statusText=hidden');
  await expect(page.getByRole('status')).toContainText('Pronto');
  const placed = await page.evaluate(() => {
    const circle = document.querySelector('[data-window-drag]');
    const line = circle?.querySelector('canvas')?.parentElement?.parentElement;
    const status = document.querySelector('[role="status"][data-status-text]');
    const mark = document.querySelector('[data-mode-mark]');
    if (!circle || !line || !status || !mark) throw new Error('circle not drawn');
    const center = (rect: DOMRect) => rect.top + rect.height / 2;
    return {
      circle: center(circle.getBoundingClientRect()),
      line: center(line.getBoundingClientRect()),
      statusWidth: status.getBoundingClientRect().width,
      markWidth: mark.getBoundingClientRect().width,
    };
  });
  expect(Math.abs(placed.line - placed.circle)).toBeLessThanOrEqual(1);
  expect(placed.statusWidth).toBeLessThanOrEqual(1);
  expect(placed.markWidth).toBeGreaterThan(0);
});

test('screenshots of the three surfaces with the status hidden, in both themes', async ({
  page,
}) => {
  mkdirSync(SHOTS, { recursive: true });
  for (const theme of THEMES) {
    await page.setViewportSize(TAB);
    await openTab(page, 'hidden', theme);
    await page.waitForTimeout(SETTLE_MS);
    await page.screenshot({ path: join(SHOTS, `${theme}-no-status-tab.png`) });
    await page.setViewportSize(WINDOW);
    await page.goto(`/assistant?surface=widget&theme=${theme}&statusText=hidden`);
    await expect(page.getByRole('status')).toContainText('Pronto');
    await page.waitForTimeout(SETTLE_MS);
    await page.screenshot({ path: join(SHOTS, `${theme}-no-status-window.png`) });
    await page.setViewportSize(CIRCLE);
    await page.route(`${E2E_ORIGIN}/widget-backdrop`, (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><html style="color-scheme:${theme}"><body style="margin:0;background:${BACKDROPS[theme === 'dark' ? 'light' : 'dark']}">
<iframe title="widget" src="/assistant?surface=widget&theme=${theme}&statusText=hidden" style="width:100vw;height:100vh;border:0;background:transparent" allowtransparency="true"></iframe>
</body></html>`,
      }),
    );
    await page.goto('/widget-backdrop');
    await expect(page.frameLocator('iframe[title="widget"]').getByRole('status')).toContainText(
      'Pronto',
    );
    await page.waitForTimeout(SETTLE_MS);
    await page.screenshot({ path: join(SHOTS, `${theme}-no-status-circle.png`) });
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  }
});
