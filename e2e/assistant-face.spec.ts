import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { type Pixels, pixelsOf, signIn } from './support.ts';

interface StillFrame {
  name: string;
  look: string;
  size: string;
  theme: 'dark' | 'light';
  reduced?: boolean;
  shaped?: Record<string, string>;
}

const STILL_AT = 2.5;
const ONE_STEP_PER_CHANNEL = 1;
const LEVEL = 0.7;
const ASLEEP = { shapes: '1', conversation: 'asleep' };
const HEARD_WHILE_THINKING = { shapes: '1', conversation: 'open', hearing: '1' };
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
  { name: 'asleep-tab-dark', look: 'idle', size: 'tab', theme: 'dark', shaped: ASLEEP },
  { name: 'asleep-compact-dark', look: 'idle', size: 'compact', theme: 'dark', shaped: ASLEEP },
  { name: 'asleep-wide-dark', look: 'idle', size: 'wide', theme: 'dark', shaped: ASLEEP },
  { name: 'asleep-tab-light', look: 'idle', size: 'tab', theme: 'light', shaped: ASLEEP },
  {
    name: 'thinking-heard-tab-dark',
    look: 'thinking',
    size: 'tab',
    theme: 'dark',
    shaped: HEARD_WHILE_THINKING,
  },
  {
    name: 'thinking-heard-compact-dark',
    look: 'thinking',
    size: 'compact',
    theme: 'dark',
    shaped: HEARD_WHILE_THINKING,
  },
  {
    name: 'thinking-heard-tab-light',
    look: 'thinking',
    size: 'tab',
    theme: 'light',
    shaped: HEARD_WHILE_THINKING,
  },
];

function largestDifference(actual: Pixels, reference: Pixels): number {
  if (actual.data.length !== reference.data.length) return Number.POSITIVE_INFINITY;
  let largest = 0;
  for (let index = 0; index < actual.data.length; index += 1) {
    largest = Math.max(largest, Math.abs((actual.data[index] ?? 0) - (reference.data[index] ?? 0)));
  }
  return largest;
}

async function steadyScreenshot(page: Page, canvas: Locator): Promise<Buffer> {
  const shots: { png: Buffer; pixels: Pixels }[] = [];
  await expect
    .poll(async () => {
      const png = await canvas.screenshot({ scale: 'device' });
      shots.push({ png, pixels: await pixelsOf(page, png) });
      const [before, now] = shots.slice(-2);
      if (before === undefined || now === undefined) return false;
      return largestDifference(now.pixels, before.pixels) <= ONE_STEP_PER_CHANNEL;
    })
    .toBe(true);
  const steady = shots.at(-1);
  if (steady === undefined) throw new Error('no screenshot of the line');
  return steady.png;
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
      guesses: '0',
      ...(frame.shaped ?? { shapes: '0' }),
      ...(frame.reduced === true ? { reduced: '1' } : {}),
    });
    await page.goto(`/assistant/signs?${query.toString()}`);
    const canvas = page.locator('[data-face-size] canvas');
    await expect(canvas).toHaveAttribute('data-renderer', 'webgl');
    await expect(canvas).toHaveAttribute(
      'data-sign',
      frame.shaped?.hearing === undefined ? 'none' : 'drawing',
    );
    const actual = await steadyScreenshot(page, canvas);
    const referencePath = info.snapshotPath(`${frame.name}.png`);
    if (info.config.updateSnapshots === 'all' || !existsSync(referencePath)) {
      expect(info.config.updateSnapshots, `no reference at ${referencePath}`).not.toBe('none');
      writeFileSync(referencePath, actual);
      return;
    }
    const difference = largestDifference(
      await pixelsOf(page, actual),
      await pixelsOf(page, readFileSync(referencePath)),
    );
    expect(difference).toBeLessThanOrEqual(ONE_STEP_PER_CHANNEL);
  });
}
