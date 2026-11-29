import { join } from 'node:path';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { E2E_DIRECTORY } from '../playwright.config.ts';
import { signIn } from './support.ts';

const SHOTS = join(E2E_DIRECTORY, '..', 'shots', 'signs');
const LIT = 150;
const STILL_AT = 2.5;
const BACK_TO_THE_LINE_MS = 1000 * 4; // 4 s
const SIGNS: Record<string, string> = {
  done: 'Feito',
  refused: 'Recusado',
  doubt: 'Dúvida',
  attention: 'Atenção',
  thinking: 'Pensando',
  lock: 'Cadeado',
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

async function litSpread(page: Page, canvas: Locator, path: string): Promise<LitSpread> {
  const png = (await canvas.screenshot({ path })).toString('base64');
  return page.evaluate(
    async ({ shot, threshold }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${shot}`;
      await image.decode();
      const painter = document.createElement('canvas');
      painter.width = image.width;
      painter.height = image.height;
      const context = painter.getContext('2d');
      if (context === null) throw new Error('no 2d context');
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, image.width, image.height);
      let count = 0;
      let farthest = 0;
      let leftmost = image.width;
      let rightmost = 0;
      for (let y = 0; y < image.height; y += 1) {
        for (let x = 0; x < image.width; x += 1) {
          const at = (y * image.width + x) * 4;
          const brightness = ((data[at] ?? 0) + (data[at + 1] ?? 0) + (data[at + 2] ?? 0)) / 3;
          if (brightness <= threshold) continue;
          count += 1;
          farthest = Math.max(farthest, Math.hypot(x - image.width / 2, y - image.height / 2));
          leftmost = Math.min(leftmost, x);
          rightmost = Math.max(rightmost, x);
        }
      }
      return {
        count,
        farthestFromCenter: farthest,
        leftmost,
        rightmost,
        width: image.width,
        height: image.height,
      };
    },
    { shot: png, threshold: LIT },
  );
}

async function openGallery(page: Page, query: Record<string, string>) {
  await signIn(page);
  await page.goto(
    `/assistant/signs?${new URLSearchParams({ theme: 'dark', ...query }).toString()}`,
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
  const canvas = await openGallery(page, { size: 'tab' });
  await page.getByRole('textbox', { name: 'Texto para escrever' }).fill('olá 10');
  await page.getByRole('button', { name: 'Escrever', exact: true }).click();
  await expect(canvas).toHaveAttribute('data-sign', 'drawing');
  await page.waitForTimeout(600);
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
