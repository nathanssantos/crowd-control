import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import type { AssistantSnapshot } from '@crowd-control/protocol';
import { E2E_DIRECTORY, E2E_HOME, E2E_ORIGIN } from '../playwright.config.ts';
import { postToService, signIn, waitUntilAnimationsEnd } from './support.ts';

const NAME = 'Case';
const SHOTS = join(E2E_DIRECTORY, '..', 'shots', 'paste-image');
const PASTED_IMAGES = join(E2E_HOME, 'pasted-images');
const TAB = { width: 300, height: 560 };
const CIRCLE_SIDE = 240;
const LONG_WAIT_MS = 10000;
const PNG_BYTES = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];
const TIME_LEFT_ANIMATIONS = ['pending-request-countdown', 'pending-request-ring'];

test.describe.configure({ mode: 'serial' });

async function snapshotOf(page: Page): Promise<AssistantSnapshot> {
  const response = await page.request.get(`${E2E_ORIGIN}/api/assistant`, {
    headers: { origin: E2E_ORIGIN },
  });
  return (await response.json()) as AssistantSnapshot;
}

async function attachedCount(page: Page): Promise<number> {
  return (await snapshotOf(page)).view.attachments?.length ?? 0;
}

async function pasteFile(
  target: Page | FrameLocator,
  file: { name: string; type: string; bytes: number[] },
): Promise<void> {
  await target.locator('body').evaluate((element, pasted) => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array(pasted.bytes)], pasted.name, { type: pasted.type }));
    element.ownerDocument.activeElement?.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, file);
}

async function clickTheMiddleOf(page: Page): Promise<void> {
  const size = page.viewportSize() ?? TAB;
  await page.mouse.click(size.width / 2, size.height / 4);
}

async function typedRequests(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const ticketResponse = await fetch('/api/events/ticket', { method: 'POST' });
    const { ticket } = (await ticketResponse.json()) as { ticket: string };
    const socket = new WebSocket(
      `ws://${window.location.host}/api/events?after=0&ticket=${encodeURIComponent(ticket)}`,
    );
    const texts: string[] = [];
    socket.addEventListener('message', (message: MessageEvent<string>) => {
      const event = JSON.parse(message.data) as {
        type: string;
        payload: { command?: { kind: string; text?: string } };
      };
      const command = event.payload.command;
      if (event.type === 'assistant.command_requested' && command?.kind === 'type_into_session') {
        texts.push(command.text ?? '');
      }
    });
    await new Promise((resolve) => {
      setTimeout(resolve, 500);
    });
    socket.close();
    return texts;
  });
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

test('in the circle, an image pasted on the focused face is attached and kept in the service folder', async ({
  page,
}) => {
  await page.setViewportSize({ width: CIRCLE_SIDE, height: CIRCLE_SIDE });
  await page.route(`${E2E_ORIGIN}/widget-backdrop`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html><body style="margin:0;background:#0b0d12">
<iframe title="widget" src="/assistant?surface=widget&theme=dark" style="width:100vw;height:100vh;border:0;background:transparent" allowtransparency="true"></iframe>
</body></html>`,
    }),
  );
  await page.goto('/widget-backdrop');
  const widget = page.frameLocator('iframe[title="widget"]');
  await expect(widget.getByRole('heading', { level: 1, name: NAME })).toBeAttached();
  await clickTheMiddleOf(page);
  await pasteFile(widget, { name: 'tela.png', type: 'image/png', bytes: PNG_BYTES });
  await expect.poll(() => attachedCount(page)).toBe(1);
  const [kept] = readdirSync(PASTED_IMAGES);
  expect(kept).toMatch(/\.png$/u);
  const { view } = await snapshotOf(page);
  const attachment = view.attachments?.[0];
  const removed = await page.request.delete(
    `${E2E_ORIGIN}/api/assistant/attachments/${attachment?.id ?? ''}`,
    { headers: { origin: E2E_ORIGIN } },
  );
  expect(removed.status()).toBe(204);
  expect(await attachedCount(page)).toBe(0);
  expect(readdirSync(PASTED_IMAGES)).toEqual([]);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('in the tab, a pasted image goes with the request sent next, typed as its path, and the list empties', async ({
  page,
}) => {
  await page.setViewportSize(TAB);
  await page.goto('/assistant?theme=dark');
  await clickTheMiddleOf(page);
  await pasteFile(page, { name: 'tela.png', type: 'image/png', bytes: PNG_BYTES });
  await expect.poll(() => attachedCount(page)).toBe(1);
  const [kept] = readdirSync(PASTED_IMAGES);
  const path = join(PASTED_IMAGES, kept ?? '');
  await postToService(page, '/assistant/simulate', {
    kind: 'pending_request',
    text: 'termina isso aqui',
  });
  const pending = page.getByRole('region', { name: 'Pedido esperando' });
  await pending.getByRole('button', { name: 'Mandar agora' }).click();
  await expect.poll(() => attachedCount(page)).toBe(0);
  await expect
    .poll(async () => (await typedRequests(page)).at(-1))
    .toBe(`termina isso aqui ${path}`);
  expect(existsSync(path)).toBe(true);
});

for (const theme of ['dark', 'light'] as const) {
  test(`in the ${theme} tab, a pasted file that is not an image is refused with a short message`, async ({
    page,
  }) => {
    await page.setViewportSize(TAB);
    await page.goto(`/assistant?theme=${theme}`);
    await clickTheMiddleOf(page);
    await pasteFile(page, { name: 'relatorio.pdf', type: 'application/pdf', bytes: [0x25] });
    await expect(page.getByText('Só dá para anexar imagem PNG, JPEG, GIF ou WebP.')).toBeVisible();
    expect(await attachedCount(page)).toBe(0);
    await waitUntilAnimationsEnd(page.locator('html'), { except: TIME_LEFT_ANIMATIONS });
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: join(SHOTS, `refused-tab-${theme}.png`) });
  });
}
