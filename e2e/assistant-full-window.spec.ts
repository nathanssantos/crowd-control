import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { E2E_DIRECTORY, E2E_ORIGIN } from '../playwright.config.ts';
import { pixelsOf, postToService, signIn } from './support.ts';

const SHOTS = join(E2E_DIRECTORY, '..', 'shots', 'face');
const WINDOW_PAGE = '/assistant?surface=widget&theme=dark';
const PANEL_PAGE = '/assistant?theme=dark';
const MAXIMIZED = { width: 1280, height: 800 };
const LARGE_MAXIMIZED = { width: 1920, height: 1080 };
const LAPTOP_FULL_SCREEN = { width: 1512, height: 982 };
const SMALL_WINDOW = { width: 700, height: 520 };
const TALL_NARROW = { width: 720, height: 1200 };
const NARROWER_THAN_THE_LARGE_WINDOW = { width: 600, height: 1000 };
const PANEL = { width: 384, height: 600 };
const RESIZED = [
  MAXIMIZED,
  LARGE_MAXIMIZED,
  TALL_NARROW,
  { width: 900, height: 700 },
  SMALL_WINDOW,
  LAPTOP_FULL_SCREEN,
  MAXIMIZED,
];
const SMALLEST_FACE_PX = 188;
const CONTROLS_COLUMN_PX = 744;
const WINDOW_PADDING_PX = 12;
const ROOM_FOR_THE_REST_PX = 96;
const CORNER_INSET_PX = 20;
const SAME_PX = 1;
const FULL_LIGHT = 255;
const SAME_LINE_SHARE = 0.05;
const LINE_SHARE_TOLERANCE = 0.25;
const ARC_COLUMN_SHARE_OF_SIDE = 0.09;

test.describe.configure({ timeout: 1000 * 90 }); // 90 s

interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}

interface Placed {
  window: { width: number; height: number };
  group: Box;
  face: Box;
  controls: Box;
  corner: Box;
  buttons: string[];
}

function expectedFaceHeight({ width, height }: { width: number; height: number }): number {
  const square = width - WINDOW_PADDING_PX * 2;
  return Math.max(SMALLEST_FACE_PX, Math.min(square, height - ROOM_FOR_THE_REST_PX));
}

function smallerSideOf(box: Box): number {
  return Math.min(box.width, box.height);
}

async function placedOf(page: Page): Promise<Placed> {
  return page.evaluate(() => {
    const boxOf = (element: Element | null | undefined) => {
      if (!element) throw new Error('face not drawn');
      const { top, bottom, left, right, width, height } = element.getBoundingClientRect();
      return { top, bottom, left, right, width, height };
    };
    const controls = document.querySelector('[data-controls]');
    const corner = Array.from(
      document.querySelectorAll('button[aria-label="Abrir no Claude Code"]'),
    ).find((button) => !controls?.contains(button));
    const face = document.querySelector('[data-face]');
    return {
      window: { width: window.innerWidth, height: window.innerHeight },
      group: boxOf(face?.parentElement),
      face: boxOf(face),
      controls: boxOf(controls),
      corner: boxOf(corner),
      buttons: Array.from(controls?.querySelectorAll('button') ?? []).map((button) => {
        const { width, height } = button.getBoundingClientRect();
        const font = getComputedStyle(button).fontSize;
        return `${button.getAttribute('aria-label') ?? button.textContent.trim()} ${String(width)}x${String(height)} ${font}`;
      }),
    };
  });
}

async function lineLightAcross(page: Page, canvas: Locator): Promise<number> {
  const box = await canvas.boundingBox();
  if (box === null) throw new Error('no canvas');
  const clip = {
    x: Math.round(
      box.x + box.width / 2 + Math.min(box.width, box.height) * ARC_COLUMN_SHARE_OF_SIDE,
    ),
    y: box.y,
    width: 1,
    height: box.height,
  };
  const pixels = await pixelsOf(page, await page.screenshot({ clip, scale: 'device' }));
  const column: number[] = [];
  for (let y = 0; y < pixels.height; y += 1) {
    const at = y * pixels.width * 4;
    column.push(Math.max(pixels.data[at] ?? 0, pixels.data[at + 1] ?? 0, pixels.data[at + 2] ?? 0));
  }
  const darkest = Math.min(...column);
  return column.reduce((total, light) => total + light - darkest, 0) / FULL_LIGHT;
}

async function openTheWindow(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await page.goto(WINDOW_PAGE);
  const canvas = page.locator('[data-face] canvas');
  await expect(canvas).toHaveAttribute('data-renderer', 'webgl');
  await expect(page.locator('html')).toHaveAttribute('data-surface', 'widget-full');
  return canvas;
}

async function resized(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await expect
    .poll(async () => Math.round((await placedOf(page)).face.height))
    .toBe(Math.round(expectedFaceHeight(size)));
  return placedOf(page);
}

function expectCenteredWithTheOpenButtonInTheCorner(placed: Placed): void {
  const { window, group, face, controls, corner } = placed;
  expect(Math.abs(face.left + face.width / 2 - window.width / 2)).toBeLessThanOrEqual(SAME_PX);
  expect(Math.abs(controls.left + controls.width / 2 - window.width / 2)).toBeLessThanOrEqual(
    SAME_PX,
  );
  expect(face.top).toBe(group.top);
  expect(controls.bottom).toBeLessThanOrEqual(group.bottom);
  expect(Math.abs(group.top + group.height / 2 - window.height / 2)).toBeLessThanOrEqual(SAME_PX);
  expect(Math.abs(corner.top - CORNER_INSET_PX)).toBeLessThanOrEqual(SAME_PX);
  expect(Math.abs(window.width - corner.right - CORNER_INSET_PX)).toBeLessThanOrEqual(SAME_PX);
}

async function answerEveryWaitingItem(page: Page): Promise<void> {
  const response = await page.request.get(`${E2E_ORIGIN}/api/assistant`, {
    headers: { origin: E2E_ORIGIN },
  });
  expect(response.ok()).toBe(true);
  const { view } = (await response.json()) as { view: { items: { id: string }[] } };
  for (const item of view.items) {
    await postToService(page, `/assistant/items/${item.id}/answer`, { decision: 'deny' });
  }
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signIn(page);
  await postToService(page, '/settings', { assistant: { name: 'Case', nameWatermark: false } });
  await postToService(page, '/assistant/mute', { muted: true });
  await answerEveryWaitingItem(page);
});

async function proposeAWaitingItem(page: Page): Promise<void> {
  await postToService(page, '/assistant/simulate', {
    kind: 'propose',
    summary: 'Mudar o modelo para o Opus',
    gateClass: 'authorize',
    setting: { key: 'model', before: 'sonnet', after: 'opus' },
  });
}

test('maximized or in full screen, the face grows with the screen, in the middle with the toolbar, and the open button goes to the top-right corner', async ({
  page,
}) => {
  mkdirSync(SHOTS, { recursive: true });
  const faces: number[] = [];
  for (const size of [MAXIMIZED, LAPTOP_FULL_SCREEN, LARGE_MAXIMIZED]) {
    await openTheWindow(page, size);
    const placed = await resized(page, size);
    expect(placed.face.width).toBeCloseTo(size.width - WINDOW_PADDING_PX * 2, 0);
    expect(placed.face.height).toBeCloseTo(size.height - ROOM_FOR_THE_REST_PX, 0);
    expectCenteredWithTheOpenButtonInTheCorner(placed);
    faces.push(placed.face.height);
    await page.screenshot({
      path: join(SHOTS, `full-window-${String(size.width)}x${String(size.height)}.png`),
    });
  }
  const [maximized, fullScreen, largeMaximized] = faces;
  expect(fullScreen).toBeGreaterThan(maximized ?? Number.POSITIVE_INFINITY);
  expect(largeMaximized).toBeGreaterThan(fullScreen ?? Number.POSITIVE_INFINITY);
});

test('a tall narrow window grows the face in height up to a square, and a window narrower than the large one stays compact', async ({
  page,
}) => {
  await openTheWindow(page, TALL_NARROW);
  const tall = await resized(page, TALL_NARROW);
  const side = TALL_NARROW.width - WINDOW_PADDING_PX * 2;
  expect(tall.face.width).toBeCloseTo(side, 0);
  expect(tall.face.height).toBeCloseTo(side, 0);
  expectCenteredWithTheOpenButtonInTheCorner(tall);
  await page.screenshot({ path: join(SHOTS, 'full-window-720x1200.png') });
  await page.setViewportSize(NARROWER_THAN_THE_LARGE_WINDOW);
  await expect(page.locator('html')).toHaveAttribute('data-surface', 'widget-compact');
});

test('the toolbar keeps the size and text of the other windows, however large the window', async ({
  page,
}) => {
  await openTheWindow(page, SMALL_WINDOW);
  const small = await resized(page, SMALL_WINDOW);
  for (const size of [MAXIMIZED, LAPTOP_FULL_SCREEN, LARGE_MAXIMIZED, TALL_NARROW]) {
    const large = await resized(page, size);
    expect(large.buttons).toEqual(small.buttons);
    expect(large.controls.height).toBe(small.controls.height);
  }
});

test('the status row sits in the centred column of the controls, above the face', async ({
  page,
}) => {
  await page.setViewportSize(LAPTOP_FULL_SCREEN);
  await page.goto(`${WINDOW_PAGE}&statusText=shown`);
  await expect(page.getByRole('status')).toContainText('Pronto');
  const row = await page.evaluate(() => {
    const header = document.querySelector('header');
    const column = document.querySelector('[data-controls]')?.parentElement;
    const face = document.querySelector('[data-face]');
    if (!header || !column || !face) throw new Error('status row not drawn');
    const box = (element: Element) => element.getBoundingClientRect().toJSON() as Box;
    return { header: box(header), column: box(column), face: box(face) };
  });
  expect(row.header.width).toBeCloseTo(CONTROLS_COLUMN_PX, 0);
  expect(Math.abs(row.header.left - row.column.left)).toBeLessThanOrEqual(SAME_PX);
  expect(row.header.bottom).toBeLessThanOrEqual(row.face.top);
});

async function scrollOf(page: Page): Promise<number> {
  return page.evaluate(() => {
    const scroller = document.querySelector('[data-window-drag]');
    if (!scroller) throw new Error('no window');
    return scroller.scrollHeight - scroller.clientHeight;
  });
}

async function bottomOfVolumePanel(page: Page): Promise<number> {
  return page.evaluate(() => {
    const button = document.querySelector('button[aria-label="Volume e voz"]');
    const panel = document.getElementById(button?.getAttribute('aria-controls') ?? '');
    if (!panel) throw new Error('volume panel closed');
    return panel.getBoundingClientRect().bottom;
  });
}

test('a waiting item and the volume panel shrink the face just enough to show without scrolling, and the face grows back when they go away', async ({
  page,
}) => {
  const canvas = await openTheWindow(page, MAXIMIZED);
  const full = await resized(page, MAXIMIZED);
  const fullLine = await lineLightAcross(page, canvas);
  await proposeAWaitingItem(page);
  const waiting = page.getByRole('region', { name: 'Esperando a sua autorização' });
  await expect(waiting).toBeVisible();
  await page.locator('main').hover();
  const volume = page.getByRole('button', { name: 'Volume e voz' });
  await volume.click();
  await expect(volume).toHaveAttribute('aria-expanded', 'true');
  await expect.poll(() => scrollOf(page)).toBeLessThanOrEqual(0);
  const shrunk = await placedOf(page);
  expect(shrunk.face.height).toBeLessThan(full.face.height);
  expect(shrunk.face.height).toBeGreaterThanOrEqual(SMALLEST_FACE_PX);
  expect(shrunk.face.width).toBe(full.face.width);
  expectCenteredWithTheOpenButtonInTheCorner(shrunk);
  const waitingBottom = await waiting.evaluate((region) => region.getBoundingClientRect().bottom);
  expect(waitingBottom).toBeLessThanOrEqual(MAXIMIZED.height);
  expect(await bottomOfVolumePanel(page)).toBeLessThanOrEqual(MAXIMIZED.height);
  const growth = smallerSideOf(shrunk.face) / smallerSideOf(full.face);
  const lineGrowth = (await lineLightAcross(page, canvas)) / fullLine;
  expect(Math.abs(lineGrowth / growth - 1)).toBeLessThanOrEqual(LINE_SHARE_TOLERANCE);
  await page.screenshot({ path: join(SHOTS, 'full-window-waiting-1280x800.png') });
  await answerEveryWaitingItem(page);
  await volume.click();
  await expect(volume).toHaveAttribute('aria-expanded', 'false');
  await expect.poll(async () => (await placedOf(page)).face.height).toBe(full.face.height);
});

test('the line grows with the smaller side of the face, from the line of the side panel', async ({
  page,
}) => {
  await page.setViewportSize(PANEL);
  await page.goto(PANEL_PAGE);
  const panelCanvas = page.locator('[data-face] canvas');
  await expect(panelCanvas).toHaveAttribute('data-renderer', 'webgl');
  const panelLine = await lineLightAcross(page, panelCanvas);
  const panelSide = smallerSideOf((await placedOf(page)).face);
  expect(panelSide).toBe(SMALLEST_FACE_PX);
  const canvas = await openTheWindow(page, LARGE_MAXIMIZED);
  for (const size of [LARGE_MAXIMIZED, TALL_NARROW, SMALL_WINDOW]) {
    const placed = await resized(page, size);
    const growth = smallerSideOf(placed.face) / panelSide;
    const lineGrowth = (await lineLightAcross(page, canvas)) / panelLine;
    expect(growth, JSON.stringify(size)).toBeGreaterThan(2);
    expect(Math.abs(lineGrowth / growth - 1), JSON.stringify(size)).toBeLessThanOrEqual(
      LINE_SHARE_TOLERANCE,
    );
  }
});

test('resizing the window by hand, smaller and larger, the face and its line follow at every step', async ({
  page,
}) => {
  const canvas = await openTheWindow(page, SMALL_WINDOW);
  const reference = await resized(page, SMALL_WINDOW);
  const referenceLine = await lineLightAcross(page, canvas);
  const steps: { face: number; line: number }[] = [];
  for (const size of RESIZED) {
    const placed = await resized(page, size);
    expectCenteredWithTheOpenButtonInTheCorner(placed);
    const line = await lineLightAcross(page, canvas);
    const growth = smallerSideOf(placed.face) / smallerSideOf(reference.face);
    expect(Math.abs(line / referenceLine / growth - 1), JSON.stringify(size)).toBeLessThanOrEqual(
      LINE_SHARE_TOLERANCE,
    );
    steps.push({ face: placed.face.height, line });
  }
  test.info().annotations.push({ type: 'steps', description: JSON.stringify(steps) });
  const [first] = steps;
  const last = steps.at(-1);
  expect(last?.face).toBe(first?.face);
  expect(Math.abs((last?.line ?? 0) / (first?.line ?? 1) - 1)).toBeLessThanOrEqual(SAME_LINE_SHARE);
});
