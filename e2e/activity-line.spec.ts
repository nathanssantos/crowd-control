import { expect, type Locator, type Page, test } from '@playwright/test';
import { sendRequest, signInWithProject } from './support.ts';

async function wordsOfALiveAgent(page: Page): Promise<Locator> {
  await signInWithProject(page);
  await sendRequest(page, 'Work slowly on this', { parallel: true });
  const words = page
    .getByRole('region', { name: 'Conversa' })
    .locator('p[aria-hidden="true"] > span')
    .first();
  await expect(words).toBeVisible();
  return words;
}

function shineOf(words: Locator): Promise<{ animation: string; gradient: string; color: string }> {
  return words.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      animation: style.animationName,
      gradient: style.backgroundImage,
      color: style.color,
    };
  });
}

test('while the agent works, the words of the activity line shine', async ({ page }) => {
  const shine = await shineOf(await wordsOfALiveAgent(page));
  expect(shine.animation).toBe('shimmer');
  expect(shine.gradient).toContain('linear-gradient');
  await page.getByRole('button', { name: 'Interromper' }).click();
});

test('with less motion asked for, the activity line is plain text', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const shine = await shineOf(await wordsOfALiveAgent(page));
  expect(shine.animation).toBe('none');
  expect(shine.gradient).toBe('none');
  expect(shine.color).not.toBe('rgba(0, 0, 0, 0)');
  await page.getByRole('button', { name: 'Interromper' }).click();
});
