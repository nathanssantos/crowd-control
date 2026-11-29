import { expect, type Page, test } from '@playwright/test';
import { signIn } from './support.ts';

const STILL_AT = 2.2;
const LEVEL = 0.6;
const SMOOTHING_COLUMNS = 3;
const RECORDED_MOMENTS = ['0.5', '1', '1.5', '2', '2.5', '3'];
const HIGHEST_SHARE = 0.85;
const LOUDEST_SHARE = 0.3;
const QUIETEST_SHARE = 0.5;

interface Trace {
  extrema: number;
  height: number;
  room: number;
}

async function traceOf(page: Page, query: Record<string, string>): Promise<Trace> {
  await page.goto(
    `/assistant/signs?${new URLSearchParams({
      theme: 'dark',
      size: 'tab',
      shapes: '0',
      conversation: 'open',
      level: String(LEVEL),
      still: String(STILL_AT),
      ...query,
    }).toString()}`,
  );
  const canvas = page.locator('[data-face-size] canvas');
  await expect(canvas).toHaveAttribute('data-renderer', 'webgl');
  await expect(canvas).toHaveAttribute('data-sign', 'none');
  const png = (await canvas.screenshot({ scale: 'device' })).toString('base64');
  return page.evaluate(
    async ({ shot, smoothing }) => {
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
      const brightest: number[] = [];
      for (let x = 0; x < image.width; x += 1) {
        let best = 0;
        let row = image.height / 2;
        for (let y = 0; y < image.height; y += 1) {
          const at = (y * image.width + x) * 4;
          const light = Math.max(data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0);
          if (light > best) {
            best = light;
            row = y;
          }
        }
        brightest.push(row);
      }
      const smooth = brightest.map((_, x) => {
        const window = brightest.slice(Math.max(0, x - smoothing), x + smoothing + 1);
        return window.reduce((sum, row) => sum + row, 0) / window.length;
      });
      let extrema = 0;
      let rising: boolean | null = null;
      for (let x = 1; x < smooth.length; x += 1) {
        const step = (smooth[x] ?? 0) - (smooth[x - 1] ?? 0);
        if (Math.abs(step) < 0.5) continue;
        const up = step > 0;
        if (rising !== null && up !== rising) extrema += 1;
        rising = up;
      }
      return {
        extrema,
        height: Math.max(...smooth) - Math.min(...smooth),
        room: image.height,
      };
    },
    { shot: png, smoothing: SMOOTHING_COLUMNS },
  );
}

for (const look of ['listening', 'speaking']) {
  test(`${look}: a low voice, a sharp consonant and silence draw different lines`, async ({
    page,
  }) => {
    await signIn(page);
    const low = await traceOf(page, { look, spectrum: 'lowVoice' });
    const sharp = await traceOf(page, { look, spectrum: 'sharp' });
    const silence = await traceOf(page, { look, spectrum: 'silence' });
    expect(sharp.extrema).toBeGreaterThan(low.extrema * 2);
    expect(silence.height).toBeLessThan(low.height / 3);
    expect(silence.height).toBeLessThan(sharp.height / 2);
  });

  test(`${look}: with reduced motion the line answers the voice more calmly`, async ({ page }) => {
    await signIn(page);
    const moving = await traceOf(page, { look, spectrum: 'lowVoice' });
    const calm = await traceOf(page, { look, spectrum: 'lowVoice', reduced: '1' });
    expect(calm.height).toBeLessThan(moving.height);
  });
}

test('the recorded voice: a vowel and a consonant draw different lines, and a pause is quieter', async ({
  page,
}) => {
  await signIn(page);
  const vowel = await traceOf(page, { look: 'speaking', spectrum: 'vowel', still: '0.6' });
  const consonant = await traceOf(page, { look: 'speaking', spectrum: 'consonant', still: '0.6' });
  const pause = await traceOf(page, { look: 'speaking', spectrum: 'quietRoom', still: '0.6' });
  expect(consonant.extrema).toBeGreaterThan(vowel.extrema * 2);
  expect(pause.height).toBeLessThan(vowel.height / 3);
  expect(pause.height).toBeGreaterThan(0);
});

test('the recorded voice lifts the line when it is loud, lowers it in the pauses, and never holds it at the top', async ({
  page,
}) => {
  await signIn(page);
  const heights: number[] = [];
  let room = 0;
  for (const still of RECORDED_MOMENTS) {
    const trace = await traceOf(page, { look: 'speaking', spectrum: 'assistantSpeaking', still });
    heights.push(trace.height);
    room = trace.room;
  }
  expect(Math.max(...heights)).toBeLessThan(room * HIGHEST_SHARE);
  expect(Math.max(...heights)).toBeGreaterThan(room * LOUDEST_SHARE);
  expect(Math.min(...heights)).toBeLessThan(Math.max(...heights) * QUIETEST_SHARE);
});
