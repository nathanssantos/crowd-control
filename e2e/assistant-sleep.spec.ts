import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { E2E_DIRECTORY } from '../playwright.config.ts';
import { type Pixels, pixelsOf, postToService, signIn } from './support.ts';

const SHOTS = join(E2E_DIRECTORY, '..', 'shots', 'face');
const LIT = 60;
const LEVEL_ROWS = 1;
const SHORTEST_LINE_SHARE = 0.3;
const SIGN_IS_OVER_MS = 1000 * 5; // 5 s

interface Surface {
  name: string;
  path: string;
  viewport: { width: number; height: number };
  surface: string;
}

const SURFACES: Surface[] = [
  {
    name: 'side panel',
    path: '/assistant?theme=dark',
    viewport: { width: 384, height: 600 },
    surface: 'panel',
  },
  {
    name: 'compact circle 168',
    path: '/assistant?surface=widget&theme=dark',
    viewport: { width: 168, height: 168 },
    surface: 'widget-compact',
  },
  {
    name: 'compact circle 300',
    path: '/assistant?surface=widget&theme=dark',
    viewport: { width: 300, height: 300 },
    surface: 'widget-compact',
  },
  {
    name: 'large window',
    path: '/assistant?surface=widget&theme=dark',
    viewport: { width: 1280, height: 800 },
    surface: 'widget-full',
  },
];

interface Band {
  litColumns: number;
  width: number;
  highestRow: number;
  lowestRow: number;
}

function brightestRows(pixels: Pixels): Band {
  const rows: number[] = [];
  for (let x = 0; x < pixels.width; x += 1) {
    let darkest = Number.POSITIVE_INFINITY;
    let brightest = Number.NEGATIVE_INFINITY;
    let brightestAt = 0;
    for (let y = 0; y < pixels.height; y += 1) {
      const at = (y * pixels.width + x) * 4;
      const light = Math.max(
        pixels.data[at] ?? 0,
        pixels.data[at + 1] ?? 0,
        pixels.data[at + 2] ?? 0,
      );
      darkest = Math.min(darkest, light);
      if (light > brightest) {
        brightest = light;
        brightestAt = y;
      }
    }
    if (brightest - darkest >= LIT) rows.push(brightestAt);
  }
  return {
    litColumns: rows.length,
    width: pixels.width,
    highestRow: Math.min(...rows),
    lowestRow: Math.max(...rows),
  };
}

async function bandOf(page: Page, canvas: Locator): Promise<Band> {
  return brightestRows(await pixelsOf(page, await canvas.screenshot({ scale: 'device' })));
}

async function openAsleep(page: Page, surface: Surface): Promise<Locator> {
  await page.setViewportSize(surface.viewport);
  await page.goto(surface.path);
  await expect(page.locator('html')).toHaveAttribute('data-surface', surface.surface);
  const canvas = page.locator('[data-face-line] canvas');
  await expect(canvas).toHaveAttribute('data-renderer', 'webgl');
  await expect(canvas).toHaveAttribute('data-rest', 'line:still');
  await expect(canvas).toHaveAttribute('data-sign', 'none');
  return canvas;
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await postToService(page, '/settings', {
    assistant: { name: 'Case', nameWatermark: false, wakeByVoice: false },
  });
  await postToService(page, '/assistant/mute', { muted: true });
});

for (const surface of SURFACES) {
  test(`asleep, the line is one level band, and falling asleep still shows the z z: ${surface.name}`, async ({
    page,
  }) => {
    mkdirSync(SHOTS, { recursive: true });
    const canvas = await openAsleep(page, surface);
    const band = await bandOf(page, canvas);
    expect(band.litColumns).toBeGreaterThan(band.width * SHORTEST_LINE_SHARE);
    expect(band.lowestRow - band.highestRow).toBeLessThanOrEqual(LEVEL_ROWS);
    await page.screenshot({ path: join(SHOTS, `asleep-${surface.name.replaceAll(' ', '-')}.png`) });

    await postToService(page, '/assistant/talk', { action: 'tap' });
    await expect(canvas).toHaveAttribute('data-rest', 'line');
    await postToService(page, '/assistant/talk', { action: 'tap' });
    await expect(canvas).toHaveAttribute('data-showing', 'sleep');
    await expect(canvas).toHaveAttribute('data-sign', 'drawing');
    await expect(canvas).toHaveAttribute('data-showing', '', { timeout: SIGN_IS_OVER_MS });
    await expect(canvas).toHaveAttribute('data-rest', 'line:still');
    await expect(canvas).toHaveAttribute('data-sign', 'none');
    await expect
      .poll(async () => {
        const after = await bandOf(page, canvas);
        return after.lowestRow - after.highestRow;
      })
      .toBeLessThanOrEqual(LEVEL_ROWS);
  });
}
