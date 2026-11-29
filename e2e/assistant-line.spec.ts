import { expect, test } from '@playwright/test';
import { E2E_ORIGIN } from '../playwright.config.ts';
import { signIn } from './support.ts';

const TAB = { width: 384, height: 600 };
const LIT = 150;
const REFERENCE_FROM_THE_EDGE = 24;
const LINE_DRAWN_MS = 1000 * 10; // 10 s

test('the line ends at the right edge with no lit column of its own', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize(TAB);
  await signIn(page);
  const unmuted = await page.request.post(`${E2E_ORIGIN}/api/assistant/mute`, {
    headers: { origin: E2E_ORIGIN },
    data: { muted: false },
  });
  expect(unmuted.ok()).toBe(true);
  await page.goto('/assistant/signs?theme=dark&size=tab&conversation=open&reduced=1');
  const canvas = page.locator('[data-face-size] canvas');
  await expect(canvas).toHaveAttribute('data-renderer', 'webgl');
  const measure = async () => {
    const shot = (
      await canvas.screenshot({
        path: `.local/shots/face/line-edge-${test.info().project.name}.png`,
      })
    ).toString('base64');
    return page.evaluate(
      async ({ png, threshold, fromTheEdge }) => {
        const image = new Image();
        image.src = `data:image/png;base64,${png}`;
        await image.decode();
        const painter = document.createElement('canvas');
        painter.width = image.width;
        painter.height = image.height;
        const context = painter.getContext('2d');
        if (context === null) throw new Error('no 2d context');
        context.drawImage(image, 0, 0);
        const count = (x: number) => {
          const { data } = context.getImageData(x, 0, 1, image.height);
          let total = 0;
          for (let index = 0; index < data.length; index += 4) {
            const brightness =
              ((data[index] ?? 0) + (data[index + 1] ?? 0) + (data[index + 2] ?? 0)) / 3;
            if (brightness > threshold) total += 1;
          }
          return total;
        };
        const lastColumns = [1, 2, 3, 4, 5, 6].map((back) => count(image.width - back));
        return { edge: Math.max(...lastColumns), inside: count(image.width - 1 - fromTheEdge) };
      },
      { png: shot, threshold: LIT, fromTheEdge: REFERENCE_FROM_THE_EDGE },
    );
  };
  await expect
    .poll(async () => (await measure()).inside, { timeout: LINE_DRAWN_MS })
    .toBeGreaterThan(0);
  const lit = await measure();
  expect(lit.inside).toBeGreaterThan(0);
  expect(lit.edge).toBeLessThanOrEqual(lit.inside);
});
