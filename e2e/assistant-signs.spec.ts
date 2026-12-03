import { join } from 'node:path';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { E2E_DIRECTORY } from '../playwright.config.ts';
import { type Pixels, pixelsOf, signIn } from './support.ts';

const SHOTS = join(E2E_DIRECTORY, '..', 'shots', 'signs');
const LIT = 150;
const STILL_AT = 2.5;
const BACK_TO_THE_LINE_MS = 1000 * 4; // 4 s
const TEXT_WRITTEN_MS = 600;
const FACE_PAUSED_AHEAD_MS = 1000 * 60; // 1 min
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
  await page.clock.pauseAt(new Date(Date.now() + FACE_PAUSED_AHEAD_MS));
  await page.getByRole('textbox', { name: 'Texto para escrever' }).fill('olá 10');
  await page.getByRole('button', { name: 'Escrever', exact: true }).click();
  await page.clock.runFor(TEXT_WRITTEN_MS);
  await expect(canvas).toHaveAttribute('data-sign', 'drawing');
  await expect(canvas).toHaveAttribute('data-showing', 'text');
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

function besideTheCore(pixels: Pixels, reach = CORE_REACH_PX): Uint8Array {
  const { width, height } = pixels;
  const beside = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (brightnessAt(pixels, x, y) <= CORE) continue;
      for (let row = Math.max(y - reach, 0); row <= Math.min(y + reach, height - 1); row += 1) {
        for (
          let column = Math.max(x - reach - 1, 0);
          column <= Math.min(x + reach, width - 1);
          column += 1
        ) {
          beside[row * width + column] = 1;
        }
      }
    }
  }
  return beside;
}

interface GlowEdgeReading {
  step: number;
  reach: number;
}

function longestGlowEdge(
  pixels: Pixels,
  columns: readonly (readonly [number, number])[],
  { step, reach }: GlowEdgeReading = { step: GLOW_STEP, reach: CORE_REACH_PX },
): number {
  const beside = besideTheCore(pixels, reach);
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
        const difference = Math.abs(brightnessAt(pixels, x + 1, y) - brightnessAt(pixels, x, y));
        run = glow && difference >= step ? run + 1 : 0;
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

const KINK_STEP = 3;
const LARGEST_GLOW_KINK_PX = 24;
const WIDE_CSS_PX = 1200;
const ROUND_FRAME_MARGIN_PX = 6;
const CANVAS_EDGE_PX = 4;

function isGlowKink(pixels: Pixels, x: number, y: number): boolean {
  const across = (at: number) =>
    Math.abs(brightnessAt(pixels, at + 1, y) - brightnessAt(pixels, at, y));
  const down = (at: number) =>
    Math.abs(brightnessAt(pixels, x, at + 1) - brightnessAt(pixels, x, at));
  const acrossKink =
    across(x) >= KINK_STEP && across(x) >= 2 * Math.max(across(x - 1), across(x + 1));
  const downKink = down(y) >= KINK_STEP && down(y) >= 2 * Math.max(down(y - 1), down(y + 1));
  return acrossKink || downKink;
}

function insideTheFrame({ width, height }: Pixels, x: number, y: number): boolean {
  const awayFromEdges =
    x >= CANVAS_EDGE_PX &&
    y >= CANVAS_EDGE_PX &&
    x < width - CANVAS_EDGE_PX &&
    y < height - CANVAS_EDGE_PX;
  const round = width === height;
  return (
    awayFromEdges &&
    (!round || Math.hypot(x - width / 2, y - height / 2) <= width / 2 - ROUND_FRAME_MARGIN_PX)
  );
}

function piecesOf(
  { width, height }: Pixels,
  { isOn, reach }: { isOn: (at: number) => boolean; reach: number },
): number[] {
  const seen = new Uint8Array(width * height);
  const sizes: number[] = [];
  for (let start = 0; start < seen.length; start += 1) {
    if (seen[start] === 1 || !isOn(start)) continue;
    const stack = [start];
    seen[start] = 1;
    let size = 0;
    for (let at = stack.pop(); at !== undefined; at = stack.pop()) {
      size += 1;
      for (const next of neighboursOf(at, { width, height, reach })) {
        if (seen[next] === 1 || !isOn(next)) continue;
        seen[next] = 1;
        stack.push(next);
      }
    }
    sizes.push(size);
  }
  return sizes;
}

function neighboursOf(
  at: number,
  { width, height, reach }: { width: number; height: number; reach: number },
): number[] {
  const x = at % width;
  const y = Math.floor(at / width);
  const around: number[] = [];
  for (let dy = -reach; dy <= reach; dy += 1) {
    for (let dx = -reach; dx <= reach; dx += 1) {
      const nx = x + dx;
      const ny = y + dy;
      if ((dx !== 0 || dy !== 0) && nx >= 0 && ny >= 0 && nx < width && ny < height) {
        around.push(ny * width + nx);
      }
    }
  }
  return around;
}

function largestGlowKink(pixels: Pixels): number {
  const beside = besideTheCore(pixels);
  const isKink = (at: number) => {
    const x = at % pixels.width;
    const y = Math.floor(at / pixels.width);
    return beside[at] === 0 && insideTheFrame(pixels, x, y) && isGlowKink(pixels, x, y);
  };
  return Math.max(0, ...piecesOf(pixels, { isOn: isKink, reach: 1 }));
}

const WHOLE_GLOW_FRAMES: Record<string, Record<string, string>> = {
  'listening loop': { look: 'listening', shapes: '1', conversation: 'open' },
  'thinking dots': { look: 'thinking', shapes: '1', conversation: 'open' },
  smile: { sign: 'smile', look: 'speaking' },
  wink: { sign: 'wink', look: 'speaking' },
  clock: { sign: 'clock', look: 'speaking' },
  'thumbs up': { sign: 'thumbsUp', look: 'speaking' },
  'musical note': { sign: 'musicalNote', look: 'speaking' },
};

for (const [shape, query] of Object.entries(WHOLE_GLOW_FRAMES)) {
  test(`the glow of the ${shape} runs on between its parts and round its corners`, async ({
    page,
  }, info) => {
    const canvas = await openGallery(page, { ...query, size: 'wide', level: '0.7', still: '1.3' });
    await expect(canvas).toHaveAttribute('data-sign', 'drawing');
    const png = await canvas.screenshot({
      scale: 'device',
      path: join(SHOTS, `${info.project.name}-whole-glow-${shape.replaceAll(' ', '-')}.png`),
    });
    const pixels = await pixelsOf(page, png);
    const scale = pixels.width / WIDE_CSS_PX;
    expect(largestGlowKink(pixels)).toBeLessThanOrEqual(LARGEST_GLOW_KINK_PX * scale);
  });
}

const END_GLOW_STEP = 2;
const END_CORE_REACH_PX = 8;
const LONGEST_END_EDGE_PX = 4;
const END_COLUMN_SHARE_OF_HALF = 0.1;
const OPEN_ENDS = [
  { name: 'smile eyes', sign: 'smile', endsInSignUnits: [-0.3, 0.3] },
  { name: 'up arrow', sign: 'arrowUp', endsInSignUnits: [0] },
] as const;

function openEndColumns(pixels: Pixels, ends: readonly number[]): (readonly [number, number])[] {
  const half = signBoxOf(pixels) / 2;
  return ends.map((at) => {
    const middle = pixels.width / 2 + at * half;
    return [
      middle - END_COLUMN_SHARE_OF_HALF * half,
      middle + END_COLUMN_SHARE_OF_HALF * half,
    ] as const;
  });
}

for (const { name, sign, endsInSignUnits } of OPEN_ENDS) {
  test(`the glow past the open ends of the ${name} fades with no straight edge`, async ({
    page,
  }, info) => {
    const longest: number[] = [];
    for (const moment of JOINED_MOMENTS) {
      const canvas = await openGallery(page, {
        sign,
        look: 'speaking',
        size: 'wide',
        level: '0.7',
        still: String(moment),
      });
      await expect(canvas).toHaveAttribute('data-sign', 'drawing');
      const png = await canvas.screenshot({
        scale: 'device',
        path: join(SHOTS, `${info.project.name}-open-ends-${sign}-${String(moment)}.png`),
      });
      const pixels = await pixelsOf(page, png);
      const scale = pixels.width / WIDE_CSS_PX;
      longest.push(
        longestGlowEdge(pixels, openEndColumns(pixels, endsInSignUnits), {
          step: END_GLOW_STEP,
          reach: Math.round(END_CORE_REACH_PX * scale),
        }) / scale,
      );
    }
    expect(Math.max(...longest)).toBeLessThanOrEqual(LONGEST_END_EDGE_PX);
  });
}

const BEND_STEP_MS = 70;
const BEND_STEPS = 6;
const LOOK_LABELS: Record<string, string> = {
  idle: 'Pronto',
  listening: 'Ouvindo',
  thinking: 'Pensando',
};
const SMALLEST_PIECE_PX = 20;
const PIECE_JOIN_PX = 2;
const PIECE_LIT = 130;
const PIECE_SHARE_OF_LARGEST = 0.05;

function brightPieces(pixels: Pixels): number {
  const isBright = (at: number) =>
    brightnessAt(pixels, at % pixels.width, Math.floor(at / pixels.width)) > PIECE_LIT;
  const scale = pixels.width / WIDE_CSS_PX;
  const sizes = piecesOf(pixels, { isOn: isBright, reach: Math.round(PIECE_JOIN_PX * scale) });
  const smallest = Math.max(
    SMALLEST_PIECE_PX * scale * scale,
    Math.max(0, ...sizes) * PIECE_SHARE_OF_LARGEST,
  );
  return sizes.filter((size) => size >= smallest).length;
}

async function piecesThroughABend(page: Page, { from, to }: { from: string; to: string }) {
  await signIn(page);
  await page.clock.install();
  await page.goto(
    `/assistant/signs?${new URLSearchParams({ theme: 'dark', guesses: '0', shapes: '1', conversation: 'open', level: '0.7', size: 'wide', look: from }).toString()}`,
  );
  const canvas = page.locator('[data-face-size] canvas');
  await expect(canvas).toHaveAttribute('data-renderer', 'webgl');
  await page.clock.runFor(BEND_STEP_MS * 10);
  await page.clock.pauseAt(new Date(Date.now() + 1000 * 60));
  await page.getByRole('radio', { name: LOOK_LABELS[to] ?? to, exact: true }).click();
  const pieces: number[] = [];
  for (let step = 0; step < BEND_STEPS; step += 1) {
    await page.clock.runFor(BEND_STEP_MS);
    const png = await canvas.screenshot({
      scale: 'device',
      path: join(SHOTS, `${test.info().project.name}-bend-${from}-${to}-${String(step)}.png`),
    });
    pieces.push(brightPieces(await pixelsOf(page, png)));
  }
  return pieces;
}

test('the bend from the dots to the listening line never shows the line in pieces', async ({
  page,
}) => {
  const pieces = await piecesThroughABend(page, { from: 'thinking', to: 'listening' });
  expect(pieces.slice(1)).toEqual([1, 1, 1, 1, 1]);
});

test('the bend from the line to the dots stays whole until the dots part', async ({ page }) => {
  const pieces = await piecesThroughABend(page, { from: 'idle', to: 'thinking' });
  expect(pieces.slice(0, 3)).toEqual([1, 1, 1]);
});

const LOOP_MIDDLE_SHARE_OF_RADIUS = 0.35;

function litInTheLoopMiddle(pixels: Pixels): number {
  const radius = signBoxOf(pixels) * LISTENING_LOOP_SHARE_OF_SIGN;
  const middle = { x: pixels.width / 2, y: pixels.height / 2 - radius };
  let lit = 0;
  for (let y = 0; y < pixels.height; y += 1) {
    for (let x = 0; x < pixels.width; x += 1) {
      const inside = Math.hypot(x - middle.x, y - middle.y) < radius * LOOP_MIDDLE_SHARE_OF_RADIUS;
      if (inside && brightnessAt(pixels, x, y) > LIT) lit += 1;
    }
  }
  return lit;
}

test('the listening loop keeps its middle open with a loud voice, in the circle and in the tab', async ({
  page,
}, info) => {
  for (const size of ['compact', 'tab']) {
    for (const moment of JOINED_MOMENTS) {
      const canvas = await openGallery(page, {
        look: 'listening',
        shapes: '1',
        conversation: 'open',
        level: '1',
        size,
        still: String(moment),
      });
      const png = await canvas.screenshot({
        scale: 'device',
        path: join(SHOTS, `${info.project.name}-loud-loop-${size}-${String(moment)}.png`),
      });
      const litInTheMiddle = litInTheLoopMiddle(await pixelsOf(page, png));
      expect({ size, moment, litInTheMiddle }).toEqual({ size, moment, litInTheMiddle: 0 });
    }
  }
});
