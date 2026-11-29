import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import type { AssistantSnapshot } from '@crowd-control/protocol';
import { E2E_DIRECTORY, E2E_ORIGIN } from '../playwright.config.ts';
import { postToService, signIn, waitUntilAnimationsEnd } from './support.ts';

const NAME = 'Case';
const SHOTS = join(E2E_DIRECTORY, '..', 'shots', 'face');
const TAB = { width: 300, height: 560 };
const BACKDROPS = { dark: '#0b0d12', light: '#f4f1ea' } as const;
const LONG_REQUEST =
  'roda os testes do checkout, depois abre o relatório de cobertura e me diz o que caiu desde ontem';
const LONG_WAIT_MS = 10000;
const TIME_LEFT_ANIMATIONS = ['pending-request-countdown', 'pending-request-ring'];

test.describe.configure({ mode: 'serial' });

async function pendingOf(page: Page): Promise<unknown> {
  const response = await page.request.get(`${E2E_ORIGIN}/api/assistant`, {
    headers: { origin: E2E_ORIGIN },
  });
  return ((await response.json()) as { view: { status: { pendingRequest: unknown } } }).view.status
    .pendingRequest;
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await postToService(page, '/settings', {
    assistant: { name: NAME, projectRequestDelayMs: LONG_WAIT_MS },
  });
  await postToService(page, '/assistant/conversation', {
    project: { sessionId: 'scripted-vscode' },
  });
});

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage();
  await signIn(page);
  await postToService(page, '/settings', { assistant: { projectRequestDelayMs: 3000 } });
  await postToService(page, '/assistant/conversation', { sessionId: null });
  await page.close();
});

test('in the tab, the pending request shows where it goes, and Escape cancels it', async ({
  page,
}) => {
  await page.setViewportSize(TAB);
  await page.goto('/assistant?theme=dark');
  await postToService(page, '/assistant/simulate', {
    kind: 'pending_request',
    text: 'roda os testes',
  });
  const pending = page.getByRole('region', { name: 'Pedido esperando' });
  await expect(pending).toContainText('roda os testes');
  await expect(pending).toContainText('para a conversa Ajustar o checkout do projeto');
  await waitUntilAnimationsEnd(page.locator('html'), { except: TIME_LEFT_ANIMATIONS });
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, 'pending-tab.png') });
  await page.keyboard.press('Escape');
  await expect(pending).toBeHidden();
  expect(await pendingOf(page)).toBeNull();
});

test('in the tab, send now sends it to the conversation at once', async ({ page }) => {
  await page.setViewportSize(TAB);
  await page.goto('/assistant?theme=dark');
  await postToService(page, '/assistant/simulate', {
    kind: 'pending_request',
    text: 'conta uma história',
  });
  const pending = page.getByRole('region', { name: 'Pedido esperando' });
  await pending.getByRole('button', { name: 'Mandar agora' }).click();
  await expect(pending).toBeHidden();
  await expect
    .poll(async () => {
      const response = await page.request.get(`${E2E_ORIGIN}/api/assistant`, {
        headers: { origin: E2E_ORIGIN },
      });
      const { view } = (await response.json()) as AssistantSnapshot;
      return view.captions.some(
        (caption) => caption.role === 'person' && caption.text === 'conta uma história',
      );
    })
    .toBe(true);
});

for (const theme of ['dark', 'light'] as const) {
  test(`in the ${theme} circle, a long request fits two lines inside the safe square, with send and cancel`, async ({
    page,
  }) => {
    const side = 240;
    await page.setViewportSize({ width: side, height: side });
    await page.route(`${E2E_ORIGIN}/widget-backdrop`, (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><html style="color-scheme:${theme}"><body style="margin:0;background:${BACKDROPS[theme]}">
<iframe title="widget" src="/assistant?surface=widget&theme=${theme}" style="width:100vw;height:100vh;border:0;background:transparent" allowtransparency="true"></iframe>
</body></html>`,
      }),
    );
    await page.goto('/widget-backdrop');
    const widget = page.frameLocator('iframe[title="widget"]');
    await expect(widget.getByRole('heading', { level: 1, name: NAME })).toBeAttached();
    await postToService(page, '/assistant/simulate', {
      kind: 'pending_request',
      text: LONG_REQUEST,
    });
    const shown = widget.locator('[data-pending-request] p[aria-hidden="true"]');
    await expect(shown).toBeVisible();
    const fit = await shown.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight);
      return {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        lines: Math.round(rect.height / lineHeight),
      };
    });
    const margin = (side - side / Math.SQRT2) / 2;
    expect(fit.lines).toBe(2);
    expect(fit.left).toBeGreaterThanOrEqual(margin - 1);
    expect(fit.right).toBeLessThanOrEqual(side - margin + 1);
    expect(fit.top).toBeGreaterThanOrEqual(margin - 1);
    await expect(widget.locator('[data-pending-request] .sr-only')).toContainText(LONG_REQUEST);
    await expect(widget.getByRole('button', { name: 'Mandar agora' })).toBeVisible();
    await expect(widget.getByRole('button', { name: 'Cancelar o pedido' })).toBeVisible();
    await waitUntilAnimationsEnd(widget.locator('html'), { except: TIME_LEFT_ANIMATIONS });
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: join(SHOTS, `pending-circle-${theme}.png`) });
    await widget.getByRole('button', { name: 'Cancelar o pedido' }).click();
    await expect.poll(() => pendingOf(page)).toBeNull();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });
}
