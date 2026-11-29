import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { signIn } from './support.ts';

interface StillFrame {
  name: string;
  look: string;
  size: string;
  theme: 'dark' | 'light';
  reduced?: boolean;
}

const STILL_AT = 2.5;
const ONE_STEP_PER_CHANNEL = 1;
const SETTLED_MS = 150;
const LEVEL = 0.7;
const FRAMES: StillFrame[] = [
  { name: 'idle-tab-dark', look: 'idle', size: 'tab', theme: 'dark' },
  { name: 'listening-tab-dark', look: 'listening', size: 'tab', theme: 'dark' },
  { name: 'thinking-tab-dark', look: 'thinking', size: 'tab', theme: 'dark' },
  { name: 'speaking-tab-dark', look: 'speaking', size: 'tab', theme: 'dark' },
  { name: 'waiting-tab-dark', look: 'waiting', size: 'tab', theme: 'dark' },
  { name: 'muted-tab-dark', look: 'muted', size: 'tab', theme: 'dark' },
  { name: 'idle-compact-dark', look: 'idle', size: 'compact', theme: 'dark' },
  { name: 'speaking-compact-dark', look: 'speaking', size: 'compact', theme: 'dark' },
  { name: 'thinking-wide-dark', look: 'thinking', size: 'wide', theme: 'dark' },
  { name: 'speaking-wide-dark', look: 'speaking', size: 'wide', theme: 'dark' },
  { name: 'idle-tab-light', look: 'idle', size: 'tab', theme: 'light' },
  { name: 'speaking-tab-light', look: 'speaking', size: 'tab', theme: 'light' },
  { name: 'thinking-tab-reduced', look: 'thinking', size: 'tab', theme: 'dark', reduced: true },
];

async function largestDifference(page: Page, actual: Buffer, reference: Buffer) {
  return page.evaluate(
    async ({ first, second }) => {
      const pixels = async (png: string) => {
        const image = new Image();
        image.src = `data:image/png;base64,${png}`;
        await image.decode();
        const painter = document.createElement('canvas');
        painter.width = image.width;
        painter.height = image.height;
        const context = painter.getContext('2d');
        if (context === null) throw new Error('no 2d context');
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height).data;
      };
      const [a, b] = await Promise.all([pixels(first), pixels(second)]);
      if (a.length !== b.length) return { largest: Number.POSITIVE_INFINITY, differing: a.length };
      let largest = 0;
      let differing = 0;
      for (let index = 0; index < a.length; index += 1) {
        const step = Math.abs((a[index] ?? 0) - (b[index] ?? 0));
        largest = Math.max(largest, step);
        if (step > 0) differing += 1;
      }
      return { largest, differing };
    },
    { first: actual.toString('base64'), second: reference.toString('base64') },
  );
}

for (const frame of FRAMES) {
  test(`the line of every look stays as it was: ${frame.name}`, async ({ page }, info) => {
    await signIn(page);
    const query = new URLSearchParams({
      look: frame.look,
      size: frame.size,
      level: String(LEVEL),
      still: String(STILL_AT),
      theme: frame.theme,
      shapes: '0',
      ...(frame.reduced === true ? { reduced: '1' } : {}),
    });
    await page.goto(`/assistant/signs?${query.toString()}`);
    const canvas = page.locator('[data-face-size] canvas');
    await expect(canvas).toHaveAttribute('data-renderer', 'webgl');
    await expect(canvas).toHaveAttribute('data-sign', 'none');
    await page.waitForTimeout(SETTLED_MS);
    const actual = await canvas.screenshot({ scale: 'device' });
    const referencePath = info.snapshotPath(`${frame.name}.png`);
    if (info.config.updateSnapshots === 'all' || !existsSync(referencePath)) {
      expect(info.config.updateSnapshots, `no reference at ${referencePath}`).not.toBe('none');
      writeFileSync(referencePath, actual);
      return;
    }
    const difference = await largestDifference(page, actual, readFileSync(referencePath));
    expect(difference.largest).toBeLessThanOrEqual(ONE_STEP_PER_CHANNEL);
  });
}
