import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, type FrameLocator, type Locator, type Page, test } from '@playwright/test';
import type { AssistantSnapshot } from '@crowd-control/protocol';
import { E2E_DIRECTORY, E2E_HOME, E2E_ORIGIN } from '../playwright.config.ts';
import {
  holdRequestsForTheScriptedConversation,
  leaveTheScriptedConversation,
  postToService,
  waitUntilAnimationsEnd,
} from './support.ts';

const NAME = 'Case';
const SHOTS = join(E2E_DIRECTORY, '..', 'shots', 'paste-image');
const PASTED_IMAGES = join(E2E_HOME, 'pasted-images');
const TAB = { width: 300, height: 560 };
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

async function clickTheFace(page: Page, surface: FrameLocator): Promise<void> {
  const face = await surface.locator('[data-face-line]').boundingBox();
  if (face === null) throw new Error('the face line is not on the screen');
  await page.mouse.click(face.x + face.width / 2, face.y + face.height / 2);
}

function keptFilesOf(images: readonly ({ id: string } | undefined)[]): string[] {
  const ids = images.map((image) => image?.id ?? '');
  return readdirSync(PASTED_IMAGES).filter((name) => ids.some((id) => name.startsWith(`${id}.`)));
}

function typedRequests(): string[] {
  const database = new DatabaseSync(join(E2E_HOME, 'crowd-control.sqlite'), { readOnly: true });
  try {
    const rows = database
      .prepare("select payload from events where type = 'assistant.command_requested' order by id")
      .all() as { payload: string }[];
    return rows.flatMap((row) => {
      const { command } = JSON.parse(row.payload) as { command: { kind: string; text?: string } };
      return command.kind === 'type_into_session' ? [command.text ?? ''] : [];
    });
  } finally {
    database.close();
  }
}

test.beforeEach(async ({ page }) => {
  await holdRequestsForTheScriptedConversation(page, NAME);
});

test.afterAll(async ({ browser }) => {
  await leaveTheScriptedConversation(browser);
});

interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

const BACKDROPS = { dark: '#0b0d12', light: '#f4f1ea' } as const;

async function openTheCircle(page: Page, { side, theme }: { side: number; theme: Theme }) {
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
  await clickTheFace(page, widget);
  return widget;
}

async function boxOf(target: Locator): Promise<Box> {
  return target.evaluate((element) => {
    const { top, bottom, left, right } = element.getBoundingClientRect();
    return { top, bottom, left, right };
  });
}

function overlaps(one: Box, other: Box): boolean {
  return (
    one.left < other.right &&
    other.left < one.right &&
    one.top < other.bottom &&
    other.top < one.bottom
  );
}

function insideTheSafeSquare(box: Box, side: number): boolean {
  const margin = (side - side / Math.SQRT2) / 2;
  return (
    box.left >= margin - 1 &&
    box.right <= side - margin + 1 &&
    box.top >= margin - 1 &&
    box.bottom <= side - margin + 1
  );
}

type Theme = keyof typeof BACKDROPS;

const TAB_BACKGROUNDS = { dark: 'rgb(24, 24, 24)', light: 'rgb(255, 255, 255)' } as const;

async function openTheTab(page: Page, theme: Theme) {
  await page.setViewportSize(TAB);
  await page.route(`${E2E_ORIGIN}/embedding-vscode-tab`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html><head><style>
html,body{margin:0;width:100%;height:100%;background:${TAB_BACKGROUNDS[theme]}}
iframe{border:0;width:100%;height:100%;background:transparent;color-scheme:${theme}}
</style></head><body><iframe title="face" src="/assistant?theme=${theme}"></iframe></body></html>`,
    }),
  );
  await page.goto('/embedding-vscode-tab');
  const face = page.frameLocator('iframe[title="face"]');
  await expect(face.getByRole('heading', { level: 1, name: NAME })).toBeAttached();
  await clickTheFace(page, face);
  return face;
}

async function restTheMouse(page: Page): Promise<void> {
  await page.mouse.move(1, 1);
}

for (const [side, theme] of [
  [168, 'dark'],
  [240, 'light'],
  [300, 'dark'],
] as const) {
  test(`in the ${theme} circle of ${String(side)} points, the chip counts the pasted images inside the safe square, apart from the rows, and its X removes the last one`, async ({
    page,
  }) => {
    const widget = await openTheCircle(page, { side, theme });
    const faceBefore = await boxOf(widget.locator('[data-face-line]'));
    await pasteFile(widget, { name: 'tela.png', type: 'image/png', bytes: PNG_BYTES });
    await pasteFile(widget, { name: 'outra.png', type: 'image/png', bytes: PNG_BYTES });
    const chip = widget.locator('[data-attached-images]');
    await expect(chip.getByRole('img', { name: '2 imagens anexadas' })).toBeVisible();
    const chipBox = await boxOf(chip);
    expect(insideTheSafeSquare(chipBox, side)).toBe(true);
    expect(await boxOf(widget.locator('[data-face-line]'))).toEqual(faceBefore);
    for (const row of ['[data-status-place]', '[data-controls-top]', '[data-controls]']) {
      expect(overlaps(chipBox, await boxOf(widget.locator(row))), row).toBe(false);
    }
    mkdirSync(SHOTS, { recursive: true });
    await waitUntilAnimationsEnd(widget.locator('html'));
    await page.screenshot({
      path: join(SHOTS, `chip-circle-${String(side)}-${theme}-hovered.png`),
    });
    await restTheMouse(page);
    await waitUntilAnimationsEnd(widget.locator('html'));
    await page.screenshot({ path: join(SHOTS, `chip-circle-${String(side)}-${theme}.png`) });
    const { view } = await snapshotOf(page);
    const [first, second] = view.attachments ?? [];
    await widget.getByRole('button', { name: 'Remover a última imagem' }).click();
    await expect(chip.getByRole('img', { name: '1 imagem anexada' })).toBeVisible();
    expect((await snapshotOf(page)).view.attachments?.map((image) => image.id)).toEqual([
      first?.id,
    ]);
    expect(keptFilesOf([second])).toEqual([]);
    await widget.getByRole('button', { name: 'Remover a última imagem' }).click();
    await expect(chip).toBeHidden();
    expect(keptFilesOf([first, second])).toEqual([]);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });
}

test('in the circle, the chip stays clear of a long pending request, and the request carries the image', async ({
  page,
}) => {
  const side = 168;
  const widget = await openTheCircle(page, { side, theme: 'dark' });
  await pasteFile(widget, { name: 'tela.png', type: 'image/png', bytes: PNG_BYTES });
  await expect.poll(() => attachedCount(page)).toBe(1);
  const [kept] = keptFilesOf((await snapshotOf(page)).view.attachments ?? []);
  await postToService(page, '/assistant/simulate', {
    kind: 'pending_request',
    text: 'roda os testes do checkout, depois abre o relatório de cobertura e me diz o que caiu',
  });
  const shown = widget.locator('[data-pending-request] p[aria-hidden="true"]');
  await expect(shown).toBeVisible();
  const chipBox = await boxOf(widget.locator('[data-attached-images]'));
  expect(overlaps(chipBox, await boxOf(shown))).toBe(false);
  expect(overlaps(chipBox, await boxOf(widget.locator('[data-pending-controls]')))).toBe(false);
  await waitUntilAnimationsEnd(widget.locator('html'), { except: TIME_LEFT_ANIMATIONS });
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, 'chip-circle-pending-dark.png') });
  await widget.getByRole('button', { name: 'Mandar agora' }).click();
  await expect(widget.locator('[data-attached-images]')).toBeHidden();
  await expect.poll(() => typedRequests().at(-1)).toMatch(new RegExp(`${String(kept)}$`, 'u'));
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

for (const theme of ['dark', 'light'] as const) {
  test(`in the ${theme} circle, a pasted file that is not an image shows the short refusal where the chip goes, for a moment`, async ({
    page,
  }) => {
    const side = 240;
    const widget = await openTheCircle(page, { side, theme });
    await pasteFile(widget, { name: 'relatorio.pdf', type: 'application/pdf', bytes: [0x25] });
    const refusal = widget.locator('[data-attachment-refusal]');
    await expect(refusal).toHaveText('Só dá para anexar imagem PNG, JPEG, GIF ou WebP.');
    expect(insideTheSafeSquare(await boxOf(refusal), side)).toBe(true);
    await waitUntilAnimationsEnd(widget.locator('html'));
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: join(SHOTS, `refused-circle-${theme}.png`) });
    await expect(refusal).toBeHidden({ timeout: 6000 });
    expect(await attachedCount(page)).toBe(0);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });
}

for (const theme of ['dark', 'light'] as const) {
  test(`in the ${theme} tab, a chip per image shows its kind and size between the face and the controls, and its X removes it`, async ({
    page,
  }) => {
    const face = await openTheTab(page, theme);
    await pasteFile(face, { name: 'tela.png', type: 'image/png', bytes: PNG_BYTES });
    await pasteFile(face, { name: 'outra.png', type: 'image/png', bytes: PNG_BYTES });
    const list = face.getByRole('list', { name: 'Imagens anexadas' });
    await expect(list.getByRole('listitem')).toHaveText(['Imagem PNG · 1 KB', 'Imagem PNG · 1 KB']);
    const pasted = (await snapshotOf(page)).view.attachments ?? [];
    const listBox = await boxOf(list);
    expect(listBox.top).toBeGreaterThanOrEqual((await boxOf(face.locator('[data-face]'))).bottom);
    expect(listBox.bottom).toBeLessThanOrEqual((await boxOf(face.locator('[data-controls]'))).top);
    await restTheMouse(page);
    await waitUntilAnimationsEnd(face.locator('html'));
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: join(SHOTS, `chips-tab-${theme}.png`) });
    const removers = list.getByRole('button', { name: 'Remover a imagem PNG · 1 KB' });
    await removers.first().click();
    await expect(list.getByRole('listitem')).toHaveCount(1);
    await removers.first().click();
    await expect(list).toBeHidden();
    expect(keptFilesOf(pasted)).toEqual([]);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });
}

test('in the tab, a pasted image goes with the request sent next, typed as its path, and the list empties', async ({
  page,
}) => {
  const face = await openTheTab(page, 'dark');
  await pasteFile(face, { name: 'tela.png', type: 'image/png', bytes: PNG_BYTES });
  await expect(face.getByRole('list', { name: 'Imagens anexadas' })).toBeVisible();
  const [kept] = keptFilesOf((await snapshotOf(page)).view.attachments ?? []);
  const path = join(PASTED_IMAGES, kept ?? '');
  await postToService(page, '/assistant/simulate', {
    kind: 'pending_request',
    text: 'termina isso aqui',
  });
  const pending = face.getByRole('region', { name: 'Pedido esperando' });
  await pending.getByRole('button', { name: 'Mandar agora' }).click();
  await expect(face.getByRole('list', { name: 'Imagens anexadas' })).toBeHidden();
  await expect.poll(() => typedRequests().at(-1)).toBe(`termina isso aqui ${path}`);
  expect(existsSync(path)).toBe(true);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

for (const theme of ['dark', 'light'] as const) {
  test(`in the ${theme} tab, a pasted file that is not an image is refused with a short message`, async ({
    page,
  }) => {
    const face = await openTheTab(page, theme);
    await pasteFile(face, { name: 'relatorio.pdf', type: 'application/pdf', bytes: [0x25] });
    await expect(face.getByText('Só dá para anexar imagem PNG, JPEG, GIF ou WebP.')).toBeVisible();
    expect(await attachedCount(page)).toBe(0);
    await restTheMouse(page);
    await waitUntilAnimationsEnd(face.locator('html'), { except: TIME_LEFT_ANIMATIONS });
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: join(SHOTS, `refused-tab-${theme}.png`) });
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });
}
