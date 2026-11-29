import { expect, test } from '@playwright/test';
import { signIn } from './support.ts';

interface StillFrame {
  name: string;
  look: string;
  size: string;
  theme: 'dark' | 'light';
  reduced?: boolean;
}

const STILL_AT = 2.5;
const ONE_STEP_PER_CHANNEL = 0.004;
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

for (const frame of FRAMES) {
  test(`the line of every look stays as it was: ${frame.name}`, async ({ page }) => {
    await signIn(page);
    const query = new URLSearchParams({
      look: frame.look,
      size: frame.size,
      level: String(LEVEL),
      still: String(STILL_AT),
      theme: frame.theme,
      ...(frame.reduced === true ? { reduced: '1' } : {}),
    });
    await page.goto(`/assistant/signs?${query.toString()}`);
    const canvas = page.locator('canvas');
    await expect(canvas).toHaveAttribute('data-renderer', 'webgl');
    await expect(canvas).toHaveScreenshot(`${frame.name}.png`, {
      scale: 'device',
      maxDiffPixels: 0,
      threshold: ONE_STEP_PER_CHANNEL,
    });
  });
}
