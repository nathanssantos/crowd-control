import { expect, test } from '@playwright/test';
import { E2E_ORIGIN } from '../playwright.config.ts';
import { signIn } from './support.ts';

test.use({ launchOptions: { args: ['--disable-webgl', '--disable-3d-apis'] } });

test('without WebGL the face still draws its line, with the state in words', async ({ page }) => {
  await signIn(page);
  const saved = await page.request.post(`${E2E_ORIGIN}/api/settings`, {
    headers: { origin: E2E_ORIGIN },
    data: { assistant: { name: 'Case' } },
  });
  expect(saved.ok()).toBe(true);
  await page.goto('/assistant');
  await expect(page.getByRole('heading', { level: 1, name: 'Case' })).toBeVisible();
  await expect(page.locator('canvas')).toHaveAttribute('data-renderer', 'line');
  await expect(page.getByRole('status')).toContainText('Case:');
  const painted = await page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
    const context = canvas.getContext('2d');
    if (context === null) return false;
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    return data.some((channel, index) => index % 4 === 3 && channel > 0);
  });
  expect(painted).toBe(true);
});
