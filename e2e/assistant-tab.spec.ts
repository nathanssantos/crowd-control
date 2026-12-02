import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type FrameLocator, type Locator, type Page, test } from '@playwright/test';
import { E2E_DIRECTORY, E2E_HOME, E2E_ORIGIN } from '../playwright.config.ts';
import { postToService, signIn, waitUntilAnimationsEnd } from './support.ts';

const NAME = 'Case';
const TAB_PAGE = '/embedding-vscode-tab';
const VIEW_BACKGROUND = 'rgb(24, 24, 24)';
const TRANSPARENT = 'rgba(0, 0, 0, 0)';
const SIDEBAR = { width: 340, height: 720 };
const LIGHT_VIEW_BACKGROUND = 'rgb(255, 255, 255)';
const SHOTS = join(E2E_DIRECTORY, '..', 'shots', 'short-tooltips');
const SHORT_TOOLTIPS = [
  { role: 'button', name: 'Ligação', text: 'Ligar' },
  { role: 'button', name: `Escutar o "Ei ${NAME}"`, text: `Escutar "ei ${NAME}"` },
  { role: 'switch', name: 'Voz', text: 'Desligar a voz' },
  { role: 'switch', name: 'Revisar antes de enviar', text: 'Revisar antes de enviar' },
  { role: 'button', name: 'Abrir no Claude Code', text: 'Abrir no Claude Code' },
] as const;

async function post(page: Page, path: string, data: unknown): Promise<void> {
  const response = await page.request.post(`${E2E_ORIGIN}/api${path}`, {
    headers: { origin: E2E_ORIGIN },
    data,
  });
  expect(response.ok(), `${path}: ${String(response.status())}`).toBe(true);
}

async function openInATab(page: Page, theme: 'dark' | 'light' = 'dark') {
  const background = theme === 'dark' ? VIEW_BACKGROUND : LIGHT_VIEW_BACKGROUND;
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.route(`${E2E_ORIGIN}${TAB_PAGE}`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html><head><style>
html,body{margin:0;width:100%;height:100%;background:${background}}
iframe{border:0;width:100%;height:100%;background:transparent;color-scheme:${theme}}
</style></head><body><iframe title="face" src="/assistant?theme=${theme}"></iframe></body></html>`,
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

test('in a tab of VS Code, attached to a project conversation or not, the face shows no mode button', async ({
  page,
}) => {
  await postToService(page, '/assistant/conversation', {
    project: { sessionId: 'scripted-vscode' },
  });
  try {
    const face = await openInATab(page);
    const row = face.locator('[data-controls]');
    await expect(row.getByRole('button', { name: 'Ligação' })).toBeVisible();
    await expect(face.getByRole('button', { name: /modo/iu })).toHaveCount(0);
    await postToService(page, '/assistant/conversation', { sessionId: null });
    await expect(row.getByRole('button', { name: 'Ligação' })).toBeVisible();
    await expect(face.getByRole('button', { name: /modo/iu })).toHaveCount(0);
  } finally {
    await postToService(page, '/assistant/conversation', { sessionId: null });
  }
});

async function shortTooltipOf(face: Page | FrameLocator, button: Locator, text: string) {
  await button.hover();
  await expect(face.getByRole('tooltip').filter({ hasText: text })).toHaveText(text);
  await waitUntilAnimationsEnd(face.locator('html'));
  const content = face.locator('[data-tooltip-placement]').filter({ hasText: text });
  const box = await content.boundingBox();
  if (box === null) throw new Error('the tooltip has no box');
  return box;
}

function expectInsideTheViewport(box: { x: number; y: number; width: number; height: number }) {
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(SIDEBAR.width);
  expect(box.y + box.height).toBeLessThanOrEqual(SIDEBAR.height);
}

test('in a tab of VS Code, review before sending switches from the face of the tab and shows filled while on', async ({
  page,
}) => {
  mkdirSync(SHOTS, { recursive: true });
  await post(page, '/settings', { assistant: { reviewBeforeSending: false } });
  const settingOf = async () => {
    const answer = await page.request.get(`${E2E_ORIGIN}/api/assistant`, {
      headers: { origin: E2E_ORIGIN },
    });
    return ((await answer.json()) as { settings: { reviewBeforeSending: boolean } }).settings
      .reviewBeforeSending;
  };
  try {
    for (const theme of ['dark', 'light'] as const) {
      const face = await openInATab(page, theme);
      const controls = face.locator('[data-controls]');
      const names = await controls
        .locator('button')
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')));
      expect(names[names.indexOf('Volume e voz') + 1]).toBe('Revisar antes de enviar');
      const review = controls.getByRole('switch', { name: 'Revisar antes de enviar' });
      await expect(review).toHaveAttribute('aria-checked', 'false');
      const offDrawing = await review.locator('svg').innerHTML();
      await review.click();
      await expect.poll(settingOf).toBe(true);
      await expect(review).toHaveAttribute('aria-checked', 'true');
      expect(await review.locator('svg').innerHTML()).not.toBe(offDrawing);
      await page.screenshot({ path: join(SHOTS, `tab-${theme}-review-on.png`) });
      await review.click();
      await expect.poll(settingOf).toBe(false);
    }
  } finally {
    await post(page, '/settings', { assistant: { reviewBeforeSending: false } });
  }
});

const SURFACES = {
  tab: (page: Page, theme: 'dark' | 'light') => openInATab(page, theme),
  'side panel': async (page: Page, theme: 'dark' | 'light') => {
    await page.goto(`/assistant?theme=${theme}`);
    await expect(page.getByRole('heading', { level: 1, name: NAME })).toBeAttached();
    return page;
  },
};

for (const [surface, open] of Object.entries(SURFACES)) {
  test(`in the ${surface}, the buttons the circle also has show its short tooltips, inside the window`, async ({
    page,
  }) => {
    mkdirSync(SHOTS, { recursive: true });
    await post(page, '/settings', { assistant: { wakeByVoice: false, voiceOn: true } });
    for (const theme of ['dark', 'light'] as const) {
      const face = await open(page, theme);
      for (const { role, name, text } of SHORT_TOOLTIPS) {
        const button = face.getByRole(role, { name, exact: true });
        expectInsideTheViewport(await shortTooltipOf(face, button, text));
        await page.screenshot({
          path: join(
            SHOTS,
            `${surface.replace(' ', '-')}-${theme}-${text.replace(/\W+/g, '-')}.png`,
          ),
        });
      }
    }
  });
}
