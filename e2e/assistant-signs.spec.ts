import { join } from 'node:path';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { E2E_DIRECTORY } from '../playwright.config.ts';
import { type Pixels, pixelsOf, signIn } from './support.ts';

const SHOTS = join(E2E_DIRECTORY, '..', 'shots', 'signs');
const LIT = 150;
const STILL_AT = 2.5;
const BACK_TO_THE_LINE_MS = 1000 * 4; // 4 s
const TEXT_WRITTEN_MS = 600;
const SIGNS: Record<string, string> = {
  done: 'Feito',
  refused: 'Recusado',
  doubt: 'Dúvida',
  attention: 'Atenção',
  thinking: 'Pensando',
  lock: 'Cadeado',
  unlocked: 'Cadeado aberto',
  heart: 'Coração',
  smile: 'Sorriso',
  wink: 'Piscadela',
  thumbsUp: 'Joinha',
  sleep: 'Sono',
  magnifier: 'Lupa',
  envelope: 'Envelope',
  clock: 'Relógio',
  lightBulb: 'Lâmpada',
  musicalNote: 'Nota musical',
  arrowUp: 'Seta para cima',
  infinity: 'Infinito',
};

interface LitSpread {
  count: number;
  farthestFromCenter: number;
  leftmost: number;
  rightmost: number;
  width: number;
  height: number;
}

function spreadOfLitPixels({ width, height, data }: Pixels): LitSpread {
  let count = 0;
  let farthest = 0;
  let leftmost = width;
  let rightmost = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      const brightness = ((data[at] ?? 0) + (data[at + 1] ?? 0) + (data[at + 2] ?? 0)) / 3;
      if (brightness <= LIT) continue;
      count += 1;
      farthest = Math.max(farthest, Math.hypot(x - width / 2, y - height / 2));
      leftmost = Math.min(leftmost, x);
      rightmost = Math.max(rightmost, x);
    }
  }
  return { count, farthestFromCenter: farthest, leftmost, rightmost, width, height };
}

async function litSpread(page: Page, canvas: Locator, path: string): Promise<LitSpread> {
  return spreadOfLitPixels(await pixelsOf(page, await canvas.screenshot({ path })));
}

async function openGallery(page: Page, query: Record<string, string>) {
  await signIn(page);
  await page.goto(
    `/assistant/signs?${new URLSearchParams({ theme: 'dark', guesses: '0', ...query }).toString()}`,
  );
  const canvas = page.locator('[data-face-size] canvas');
  await expect(canvas).toHaveAttribute('data-renderer', 'webgl');
  return canvas;
}

for (const [sign, label] of Object.entries(SIGNS)) {
  test(`${label} fits inside the round widget`, async ({ page }, info) => {
    const canvas = await openGallery(page, { sign, size: 'compact', still: String(STILL_AT) });
    await expect(canvas).toHaveAttribute('data-sign', 'drawing');
    const spread = await litSpread(
      page,
      canvas,
      join(SHOTS, `${info.project.name}-compact-${sign}.png`),
    );
    expect(spread.count).toBeGreaterThan(0);
    expect(spread.farthestFromCenter).toBeLessThan(spread.width / 2);
  });

  test(`${label} takes the middle of the tab and leaves its edges dark`, async ({ page }, info) => {
    const canvas = await openGallery(page, { sign, size: 'tab', still: String(STILL_AT) });
    await expect(canvas).toHaveAttribute('data-sign', 'drawing');
    const spread = await litSpread(
      page,
      canvas,
      join(SHOTS, `${info.project.name}-tab-${sign}.png`),
    );
    expect(spread.count).toBeGreaterThan(0);
    expect(spread.leftmost).toBeGreaterThan(spread.width / 4);
    expect(spread.rightmost).toBeLessThan((spread.width * 3) / 4);
    expect(spread.farthestFromCenter).toBeLessThan(spread.height / 2);
  });
}

test('a sign clicked in the gallery folds in, holds and goes back to the line', async ({
  page,
}) => {
  const canvas = await openGallery(page, { size: 'tab', look: 'speaking', level: '0.6' });
  await expect(canvas).toHaveAttribute('data-sign', 'none');
  await page.getByRole('button', { name: 'Coração', exact: true }).click();
  await expect(canvas).toHaveAttribute('data-sign', 'drawing');
  await expect(canvas).toHaveAttribute('data-sign', 'none', { timeout: BACK_TO_THE_LINE_MS });
});

test('a short text is written with the stroke font', async ({ page }, info) => {
  await page.clock.install();
  const canvas = await openGallery(page, { size: 'tab' });
  await page.getByRole('textbox', { name: 'Texto para escrever' }).fill('olá 10');
  await page.getByRole('button', { name: 'Escrever', exact: true }).click();
  await expect(canvas).toHaveAttribute('data-sign', 'drawing');
  await page.clock.runFor(TEXT_WRITTEN_MS);
  const spread = await litSpread(page, canvas, join(SHOTS, `${info.project.name}-tab-text.png`));
  expect(spread.count).toBeGreaterThan(0);
  expect(spread.leftmost).toBeGreaterThan(0);
});

test('with reduced motion a sign still shows and goes away', async ({ page }) => {
  const canvas = await openGallery(page, { size: 'compact', reduced: '1', conversation: 'open' });
  await page.getByRole('button', { name: 'Feito', exact: true }).click();
  await expect(canvas).toHaveAttribute('data-sign', 'drawing');
  await expect(canvas).toHaveAttribute('data-sign', 'none', { timeout: BACK_TO_THE_LINE_MS });
});

const GLOW_STEP = 3;
const CORE = 70;
const CORE_REACH_PX = 4;
const LONGEST_GLOW_EDGE_ROWS = 8;
const SIGN_SHARE_OF_SIDE = 0.66;
const LISTENING_LOOP_SHARE_OF_SIGN = 0.2;
const THINKING_DOTS = [-0.56, 0, 0.56];
const THINKING_DOT_RADIUS = 0.13;
const JOINED_MOMENTS = [0.5, 1.3, 2.5];

function brightnessAt({ data, width }: Pixels, x: number, y: number): number {
  const at = (y * width + x) * 4;
  return Math.max(data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0);
}

function besideTheCore(pixels: Pixels): Uint8Array {
  const { width, height } = pixels;
  const beside = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (brightnessAt(pixels, x, y) <= CORE) continue;
      for (
        let row = Math.max(y - CORE_REACH_PX, 0);
        row <= Math.min(y + CORE_REACH_PX, height - 1);
        row += 1
      ) {
        for (
          let column = Math.max(x - CORE_REACH_PX - 1, 0);
          column <= Math.min(x + CORE_REACH_PX, width - 1);
          column += 1
        ) {
          beside[row * width + column] = 1;
        }
      }
    }
  }
  return beside;
}

function longestGlowEdge(pixels: Pixels, columns: readonly (readonly [number, number])[]): number {
  const beside = besideTheCore(pixels);
  let longest = 0;
  for (const [from, to] of columns) {
    for (
      let x = Math.max(Math.floor(from), 0);
      x < Math.min(Math.ceil(to), pixels.width - 1);
      x += 1
    ) {
      let run = 0;
      for (let y = 0; y < pixels.height; y += 1) {
        const glow = beside[y * pixels.width + x] === 0 && beside[y * pixels.width + x + 1] === 0;
        const step = Math.abs(brightnessAt(pixels, x + 1, y) - brightnessAt(pixels, x, y));
        run = glow && step >= GLOW_STEP ? run + 1 : 0;
        longest = Math.max(longest, run);
      }
    }
  }
  return longest;
}

function signBoxOf({ width, height }: Pixels): number {
  return Math.min(width, height) * SIGN_SHARE_OF_SIDE;
}

function listeningJoinColumns(pixels: Pixels): (readonly [number, number])[] {
  const loop = signBoxOf(pixels) * LISTENING_LOOP_SHARE_OF_SIGN;
  return [[pixels.width / 2 - loop, pixels.width / 2 + loop]];
}

function thinkingDotColumns(pixels: Pixels): (readonly [number, number])[] {
  const half = signBoxOf(pixels) / 2;
  return THINKING_DOTS.map((at) => {
    const middle = pixels.width / 2 + at * half;
    return [middle - THINKING_DOT_RADIUS * half, middle + THINKING_DOT_RADIUS * half] as const;
  });
}

const JOINED_SHAPES = [
  { shape: 'listening', look: 'listening', columns: listeningJoinColumns },
  { shape: 'thinking dots', look: 'thinking', columns: thinkingDotColumns },
] as const;

for (const { shape, look, columns } of JOINED_SHAPES) {
  for (const size of ['tab', 'compact', 'wide']) {
    test(`the ${shape} shape closes with no seam in its glow: ${size}`, async ({ page }, info) => {
      const longest: number[] = [];
      for (const moment of JOINED_MOMENTS) {
        const canvas = await openGallery(page, {
          look,
          size,
          shapes: '1',
          conversation: 'open',
          level: '0.7',
          still: String(moment),
        });
        await expect(canvas).toHaveAttribute('data-sign', 'drawing');
        const png = await canvas.screenshot({
          scale: 'device',
          path: join(SHOTS, `${info.project.name}-joined-${look}-${size}-${String(moment)}.png`),
        });
        const pixels = await pixelsOf(page, png);
        longest.push(longestGlowEdge(pixels, columns(pixels)));
      }
      expect(Math.max(...longest)).toBeLessThanOrEqual(LONGEST_GLOW_EDGE_ROWS);
    });
  }
}
