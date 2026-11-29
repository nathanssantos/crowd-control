import { expect, type Page, test } from '@playwright/test';
import { E2E_ORIGIN } from '../playwright.config.ts';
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

test('in a tab of VS Code the buttons show without the pointer, the open button among them, and no messages', async ({
  page,
}) => {
  const face = await openInATab(page);
  const row = face.locator('[data-controls]');
  await expect(row).toHaveCSS('opacity', '1');
  await expect(face.locator('[data-write]')).toHaveCSS('opacity', '1');
  await expect(row.getByRole('button', { name: 'Abrir no Claude Code' })).toBeVisible();
  await expect(face.locator('[data-face]').getByRole('button')).toHaveCount(0);
  await expect(face.getByRole('region', { name: 'Legenda' })).toHaveCount(0);
});
