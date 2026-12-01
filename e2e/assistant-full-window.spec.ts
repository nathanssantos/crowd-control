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
const PANEL = { width: 384, height: 600 };
const RESIZED = [
  MAXIMIZED,
  LARGE_MAXIMIZED,
  { width: 900, height: 700 },
  SMALL_WINDOW,
  LAPTOP_FULL_SCREEN,
  MAXIMIZED,
];
const SMALLEST_FACE_PX = 188;
const FACE_WIDTH_AT_SMALLEST_PX = 744;
const WINDOW_PADDING_PX = 12;
const ROOM_FOR_THE_REST_PX = 96;
const CORNER_INSET_PX = 20;
const SAME_PX = 1;
const LINE_SHARE_TOLERANCE = 0.25;
const ARC_COLUMN_SHARE_OF_HEIGHT = 0.09;

test.use({ deviceScaleFactor: 2 });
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
  const byWidth = ((width - WINDOW_PADDING_PX * 2) * SMALLEST_FACE_PX) / FACE_WIDTH_AT_SMALLEST_PX;
  return Math.max(SMALLEST_FACE_PX, Math.min(byWidth, height - ROOM_FOR_THE_REST_PX));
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

async function lineThickness(page: Page, canvas: Locator): Promise<number> {
  const box = await canvas.boundingBox();
  if (box === null) throw new Error('no canvas');
  const clip = {
    x: Math.round(box.x + box.width / 2 + box.height * ARC_COLUMN_SHARE_OF_HEIGHT),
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
  const brightest = Math.max(...column);
  const darkest = Math.min(...column);
  return column.filter((light) => light > darkest + (brightest - darkest) / 2).length;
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

test('maximized or in full screen, the face grows with the screen, in the middle with the toolbar, and the open button goes to the top-right corner', async ({
  page,
}) => {
  mkdirSync(SHOTS, { recursive: true });
  const faces: number[] = [];
  for (const size of [MAXIMIZED, LAPTOP_FULL_SCREEN, LARGE_MAXIMIZED]) {
    await openTheWindow(page, size);
    const placed = await resized(page, size);
    expect(placed.face.width).toBeCloseTo(size.width - WINDOW_PADDING_PX * 2, 0);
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

test('the toolbar keeps the size and text of the other windows, however large the window', async ({
  page,
}) => {
  await openTheWindow(page, SMALL_WINDOW);
  const small = await resized(page, SMALL_WINDOW);
  for (const size of [MAXIMIZED, LAPTOP_FULL_SCREEN, LARGE_MAXIMIZED]) {
    const large = await resized(page, size);
    expect(large.buttons).toEqual(small.buttons);
    expect(large.controls.height).toBe(small.controls.height);
  }
});

test('the line grows with the face, and a small window draws the face and the line of the side panel', async ({
  page,
}) => {
  await page.setViewportSize(PANEL);
  await page.goto(PANEL_PAGE);
  const panelCanvas = page.locator('[data-face] canvas');
  await expect(panelCanvas).toHaveAttribute('data-renderer', 'webgl');
  const panelLine = await lineThickness(page, panelCanvas);
  const panelFace = (await placedOf(page)).face.height;
  const canvas = await openTheWindow(page, SMALL_WINDOW);
  const small = await resized(page, SMALL_WINDOW);
  expect(small.face.height).toBe(panelFace);
  expect(Math.abs((await lineThickness(page, canvas)) - panelLine)).toBeLessThanOrEqual(SAME_PX);
  const large = await resized(page, LARGE_MAXIMIZED);
  const growth = large.face.height / small.face.height;
  const lineGrowth = (await lineThickness(page, canvas)) / panelLine;
  expect(growth).toBeGreaterThan(2);
  expect(Math.abs(lineGrowth / growth - 1)).toBeLessThanOrEqual(LINE_SHARE_TOLERANCE);
});

test('resizing the window by hand, smaller and larger, the face and its line follow at every step', async ({
  page,
}) => {
  const canvas = await openTheWindow(page, SMALL_WINDOW);
  const reference = await resized(page, SMALL_WINDOW);
  const referenceLine = await lineThickness(page, canvas);
  const steps: { face: number; line: number }[] = [];
  for (const size of RESIZED) {
    const placed = await resized(page, size);
    expectCenteredWithTheOpenButtonInTheCorner(placed);
    const line = await lineThickness(page, canvas);
    const growth = placed.face.height / reference.face.height;
    expect(Math.abs(line / referenceLine / growth - 1), JSON.stringify(size)).toBeLessThanOrEqual(
      LINE_SHARE_TOLERANCE,
    );
    steps.push({ face: placed.face.height, line });
  }
  test.info().annotations.push({ type: 'steps', description: JSON.stringify(steps) });
  const [first] = steps;
  const last = steps.at(-1);
  expect(last?.face).toBe(first?.face);
  expect(Math.abs((last?.line ?? 0) - (first?.line ?? 0))).toBeLessThanOrEqual(SAME_PX);
});
