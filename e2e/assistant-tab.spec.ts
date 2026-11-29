import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { E2E_HOME, E2E_ORIGIN } from '../playwright.config.ts';
import { signIn } from './support.ts';

const NAME = 'Case';
const TAB_PAGE = '/embedding-vscode-tab';
const VIEW_BACKGROUND = 'rgb(24, 24, 24)';
const TRANSPARENT = 'rgba(0, 0, 0, 0)';
const SIDEBAR = { width: 340, height: 720 };

async function post(page: Page, path: string, data: unknown): Promise<void> {
  const response = await page.request.post(`${E2E_ORIGIN}/api${path}`, {
    headers: { origin: E2E_ORIGIN },
    data,
  });
  expect(response.ok(), `${path}: ${String(response.status())}`).toBe(true);
}

async function openInATab(page: Page) {
  await page.route(`${E2E_ORIGIN}${TAB_PAGE}`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html><head><style>
html,body{margin:0;width:100%;height:100%;background:${VIEW_BACKGROUND}}
iframe{border:0;width:100%;height:100%;background:transparent;color-scheme:dark}
</style></head><body><iframe title="face" src="/assistant?theme=dark"></iframe></body></html>`,
    }),
  );
  await page.goto(TAB_PAGE);
  const face = page.frameLocator('iframe[title="face"]');
  await expect(face.getByRole('heading', { level: 1, name: NAME })).toBeAttached();
  return face;
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(SIDEBAR);
  await signIn(page);
  await post(page, '/settings', { assistant: { name: NAME } });
});

test('in a tab of VS Code the face has no background of its own, so the view shows through', async ({
  page,
}, testInfo) => {
  const face = await openInATab(page);
  for (const selector of ['html', 'body', '[data-face]']) {
    await expect(face.locator(selector).first()).toHaveCSS('background-color', TRANSPARENT);
  }
  await testInfo.attach('tab', { body: await page.screenshot(), contentType: 'image/png' });
});

test('in a tab of VS Code the buttons show without the pointer, the open button among them, and no messages, picker or write box', async ({
  page,
}) => {
  const face = await openInATab(page);
  const row = face.locator('[data-controls]');
  await expect(row).toHaveCSS('opacity', '1');
  await expect(face.locator('[data-write]')).toHaveCount(0);
  await expect(face.getByRole('combobox', { name: 'Conversa' })).toHaveCount(0);
  await expect(row.getByRole('button', { name: 'Abrir no Claude Code' })).toBeVisible();
  await expect(face.locator('[data-face]').getByRole('button')).toHaveCount(0);
  for (const name of [/^Modelo/, /^Esforço/, /^Voz/]) {
    const select = row.getByRole('combobox', { name });
    await expect(select).toHaveCSS('background-color', TRANSPARENT);
    await expect(select).toHaveCSS('border-top-color', TRANSPARENT);
  }
  await expect(face.getByRole('region', { name: 'Legenda' })).toHaveCount(0);
});

test('in a tab, hovering the line shows the followed conversation over the line, clear of the buttons, and nothing once it is detached', async ({
  page,
}) => {
  const face = await openInATab(page);
  await post(page, '/assistant/conversation', { project: { sessionId: 'scripted-vscode' } });
  try {
    await face.locator('[data-face-line]').hover();
    const tooltip = face.getByRole('tooltip');
    await expect(tooltip).toContainText('Ajustar o checkout');
    await expect(tooltip).toContainText('Modelo: Sonnet');
    await expect(tooltip).toContainText('Esforço: Alto');
    const shown = await face.locator('[data-tooltip-placement]').boundingBox();
    const line = await face.locator('[data-face-line]').boundingBox();
    const row = await face.locator('[data-controls]').boundingBox();
    if (shown === null || line === null || row === null) throw new Error('nothing to measure');
    expect(shown.y).toBeGreaterThanOrEqual(line.y);
    expect(shown.y + shown.height).toBeLessThanOrEqual(line.y + line.height);
    expect(shown.y + shown.height).toBeLessThanOrEqual(row.y);
    await post(page, '/assistant/conversation', { sessionId: null });
    await expect(tooltip).toHaveCount(0);
  } finally {
    await post(page, '/assistant/conversation', { sessionId: null });
  }
});

test('a reload of the tab keeps it signed in, with the token only handed over in the address', async ({
  browser,
}) => {
  const fresh = await browser.newContext({ viewport: SIDEBAR });
  const page = await fresh.newPage();
  const token = readFileSync(join(E2E_HOME, 'token'), 'utf8').trim();
  await page.route(`${E2E_ORIGIN}${TAB_PAGE}`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html><body style="margin:0"><iframe title="face" style="border:0;width:100vw;height:100vh" src="/assistant?theme=dark#token=${token}"></iframe></body></html>`,
    }),
  );
  await page.goto(TAB_PAGE);
  const face = page.frameLocator('iframe[title="face"]');
  await expect(face.getByRole('heading', { level: 1, name: NAME })).toBeAttached();
  const frame = page.frames().find((each) => each.url().includes('/assistant'));
  if (frame === undefined) throw new Error('the face frame is missing');
  expect(frame.url()).not.toContain('token=');
  await frame.evaluate(() => {
    window.location.reload();
  });
  await expect(face.getByRole('heading', { level: 1, name: NAME })).toBeAttached();
  await expect(face.getByRole('heading', { name: 'Você ainda não entrou' })).toHaveCount(0);
  await fresh.close();
});
