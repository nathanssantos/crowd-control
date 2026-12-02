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
