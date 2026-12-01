import { expect, type Page, test } from '@playwright/test';
import { signIn } from './support.ts';

const GUESSES = ['asleep', 'awake', 'listening', 'thinking', 'speaking', 'waiting', 'muted'];
const NAMES = [
  'Pronto, dormindo',
  'Em conversa, pode falar',
  'Ouvindo',
  'Pensando',
  'Falando',
  'Esperando você',
  'No mudo',
];
const WINDOW = [1, 1.35, 1.7, 2.05];
const GRID = 28;
const LIT = 70;
const FARTHEST_APART = 0.25;
const BOTH_THE_LINE = new Set(['asleep|awake']);
const SIGN_IS_OVER_MS = 1000 * 3; // 3 s

type Mask = boolean[];

interface Box {
  guess: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

async function masksOf(page: Page, png: Buffer, boxes: Box[]): Promise<Map<string, Mask>> {
  const masks = await page.evaluate(
    async ({ shot, places, grid, threshold }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${shot}`;
      await image.decode();
      const painter = document.createElement('canvas');
      painter.width = image.width;
      painter.height = image.height;
      const context = painter.getContext('2d');
      if (context === null) throw new Error('no 2d context');
      context.drawImage(image, 0, 0);
      return places.map((place) => {
        const width = Math.round(place.width);
        const height = Math.round(place.height);
        const { data } = context.getImageData(
          Math.round(place.left),
          Math.round(place.top),
          width,
          height,
        );
        const cells: boolean[] = Array.from({ length: grid * grid }, () => false);
        for (let y = 0; y < height; y += 1) {
          for (let x = 0; x < width; x += 1) {
            const at = (y * width + x) * 4;
            const strongest = Math.max(data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0);
            if (strongest < threshold) continue;
            cells[Math.floor((y / height) * grid) * grid + Math.floor((x / width) * grid)] = true;
          }
        }
        return [place.guess, cells] as const;
      });
    },
    { shot: png.toString('base64'), places: boxes, grid: GRID, threshold: LIT },
  );
  return new Map(masks);
}

function apart(first: Mask, second: Mask): number {
  let both = 0;
  let either = 0;
  first.forEach((lit, cell) => {
    const other = second[cell] ?? false;
    if (lit && other) both += 1;
    if (lit || other) either += 1;
  });
  return either === 0 ? 0 : 1 - both / either;
}

async function masksOverTheWindow(page: Page, query: Record<string, string>) {
  const masks = new Map<string, Mask>(GUESSES.map((guess) => [guess, []]));
  for (const still of WINDOW) {
    await page.goto(
      `/assistant/signs?${new URLSearchParams({ theme: 'dark', size: 'compact', ...query, still: String(still) }).toString()}`,
    );
    const strip = page.locator('[data-guess]').first().locator('xpath=..');
    for (const guess of GUESSES) {
      await expect(page.locator(`[data-guess="${guess}"] canvas`)).toHaveAttribute(
        'data-renderer',
        'webgl',
      );
    }
    const boxes = await strip.evaluate((list, guesses) => {
      const origin = list.getBoundingClientRect();
      const scale = window.devicePixelRatio;
      return guesses.map((guess) => {
        const canvas = list.querySelector(`[data-guess="${guess}"] canvas`);
        const rect = canvas?.getBoundingClientRect() ?? origin;
        return {
          guess,
          left: (rect.left - origin.left) * scale,
          top: (rect.top - origin.top) * scale,
          width: rect.width * scale,
          height: rect.height * scale,
        };
      });
    }, GUESSES);
    const found = await masksOf(page, await strip.screenshot({ scale: 'device' }), boxes);
    for (const guess of GUESSES) {
      const union = masks.get(guess) ?? [];
      masks.set(
        guess,
        (found.get(guess) ?? []).map((lit, cell) => lit || (union[cell] ?? false)),
      );
    }
  }
  return masks;
}

for (const reduced of [false, true]) {
  for (const level of ['0', '0.5']) {
    test(`every pair of states draws a different shape, but asleep and awake, both the line, level ${level}${reduced ? ', reduced motion' : ''}`, async ({
      page,
    }) => {
      await signIn(page);
      const masks = await masksOverTheWindow(page, {
        level,
        ...(reduced ? { reduced: '1' } : {}),
      });
      for (const guess of GUESSES) {
        expect(masks.get(guess)?.some(Boolean), `${guess} draws something`).toBe(true);
      }
      for (const [index, first] of GUESSES.entries()) {
        for (const second of GUESSES.slice(index + 1)) {
          if (BOTH_THE_LINE.has(`${first}|${second}`)) continue;
          const distance = apart(masks.get(first) ?? [], masks.get(second) ?? []);
          expect(distance, `${first} and ${second}`).toBeGreaterThanOrEqual(FARTHEST_APART);
        }
      }
    });
  }
}

test('the guess strip hides the names until asked, and shuffles', async ({ page }) => {
  await signIn(page);
  await page.goto('/assistant/signs?theme=dark');
  const strip = page.getByRole('region', { name: 'Adivinhe o estado' });
  for (const name of NAMES) await expect(strip.getByText(name, { exact: true })).toHaveCount(0);
  await strip.getByText('Mostrar os nomes', { exact: true }).click();
  for (const name of NAMES) await expect(strip.getByText(name, { exact: true })).toBeVisible();
  await strip.getByRole('button', { name: 'Embaralhar' }).click();
  await expect(strip.locator('[data-guess]')).toHaveCount(GUESSES.length);
});

test('muting and falling asleep each open with a short sign, then the line keeps its shape', async ({
  page,
}) => {
  await signIn(page);
  await page.goto('/assistant/signs?theme=dark&size=compact&conversation=open');
  const face = page.locator('[data-face-size] canvas');
  await expect(face).toHaveAttribute('data-rest', 'line');
  await page.getByRole('radio', { name: 'No mudo' }).click();
  await expect(face).toHaveAttribute('data-showing', 'refused');
  await expect(face).toHaveAttribute('data-showing', '', { timeout: SIGN_IS_OVER_MS });
  await expect(face).toHaveAttribute('data-rest', 'figure:muted');
  await page.getByRole('radio', { name: 'Pronto' }).click();
  await expect(face).toHaveAttribute('data-rest', 'line');
  await page.getByRole('radio', { name: 'Dormindo' }).click();
  await expect(face).toHaveAttribute('data-showing', 'sleep');
  await expect(face).toHaveAttribute('data-showing', '', { timeout: SIGN_IS_OVER_MS });
  await expect(face).toHaveAttribute('data-rest', 'line:still');
});
