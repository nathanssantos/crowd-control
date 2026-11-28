import { expect, test } from '@playwright/test';
import { signIn } from './support.ts';

const WIDGET = { width: 360, height: 140 };
const LIT = 150;
const REFERENCE_FROM_THE_EDGE = 24;

test('the line ends at the right edge with no lit column of its own', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize(WIDGET);
  await signIn(page);
  await page.goto('/assistant?surface=widget&theme=dark');
  const canvas = page.locator('canvas');
  await expect(canvas).toHaveAttribute('data-renderer', 'webgl');
  await page.waitForTimeout(500);
  const shot = (
    await canvas.screenshot({ path: `.local/shots/face/line-edge-${test.info().project.name}.png` })
  ).toString('base64');
  const lit = await page.evaluate(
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
  expect(lit.inside).toBeGreaterThan(0);
  expect(lit.edge).toBeLessThanOrEqual(lit.inside);
});
