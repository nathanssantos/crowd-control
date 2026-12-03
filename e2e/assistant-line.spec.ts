import { expect, type Locator, type Page, test } from '@playwright/test';
import { E2E_ORIGIN } from '../playwright.config.ts';
import { type Pixels, pixelsOf, postToService, signIn } from './support.ts';

const TAB = { width: 384, height: 600 };
const CIRCLE = { width: 240, height: 240 };
const LIT = 150;
const REFERENCE_FROM_THE_EDGE = 24;
const LINE_DRAWN_MS = 1000 * 10; // 10 s
const TAB_PAGE = '/embedding-vscode-tab';
const SLOW_REQUEST = 'pensa devagar';
const ASIDE_WHILE_THINKING = 'e manda por email';
const JOINS_THE_REQUEST_MS = 1000 * 5; // 5 s
const ASIDE_MS = 1000 * 8; // 8 s
const STATE_CHANGES_MS = 1000 * 10; // 10 s
const SIDES = [
  [0.1, 0.25],
  [0.75, 0.9],
] as const;
const DOTS = [0.33, 0.67] as const;
const RING_SHARE_OF_HEIGHT = 0.06;
const FROZEN_AHEAD_OF_EVERY_FRAME_MS = 1000 * 2; // 2 s
const SHAPE_SETTLES_MS = 600;

test('the line ends at the right edge with no lit column of its own', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize(TAB);
  await signIn(page);
  const atRest = await page.request.post(`${E2E_ORIGIN}/api/assistant/mute`, {
    headers: { origin: E2E_ORIGIN },
    data: { muted: true },
  });
  expect(atRest.ok()).toBe(true);
  await page.goto('/assistant/signs?theme=dark&guesses=0&size=tab&conversation=open&reduced=1');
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

interface ThinkingFace {
  sideLit: number;
  ringColumns: number;
}

interface Column {
  lit: number;
  span: number;
}

function litAt({ data, width }: Pixels, x: number, y: number): number {
  const at = (y * width + x) * 4;
  return Math.max(data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0);
}

function columnAt(pixels: Pixels, x: number): Column {
  let lit = 0;
  let first = -1;
  let last = -1;
  for (let y = 0; y < pixels.height; y += 1) {
    if (litAt(pixels, x, y) <= LIT) continue;
    lit += 1;
    if (first < 0) first = y;
    last = y;
  }
  return { lit, span: last - first };
}

function columnsBetween(pixels: Pixels, [from, to]: readonly [number, number]): Column[] {
  const columns: Column[] = [];
  for (let x = Math.round(from * pixels.width); x < Math.round(to * pixels.width); x += 1) {
    columns.push(columnAt(pixels, x));
  }
  return columns;
}

function thinkingFaceOf(pixels: Pixels): ThinkingFace {
  const sides = SIDES.flatMap((side) => columnsBetween(pixels, side));
  const ringSpan = RING_SHARE_OF_HEIGHT * pixels.height;
  return {
    sideLit: sides.reduce((sum, column) => sum + column.lit, 0),
    ringColumns: columnsBetween(pixels, DOTS).filter((column) => column.span >= ringSpan).length,
  };
}

async function measureThinkingFace(page: Page, canvas: Locator, shot: string) {
  const clip = await canvas.boundingBox();
  if (clip === null) throw new Error(`the face is not on the screen for ${shot}`);
  const png = await canvas.page().screenshot({
    clip,
    scale: 'device',
    path: `.local/shots/face/${shot}-${test.info().project.name}.png`,
  });
  return thinkingFaceOf(await pixelsOf(page, png));
}

interface AssistantStatus {
  state: string;
  rootTurnRunning: boolean;
  hearingWhileThinking: boolean;
}

async function assistantStatus(page: Page): Promise<AssistantStatus> {
  const response = await page.request.get(`${E2E_ORIGIN}/api/assistant`, {
    headers: { origin: E2E_ORIGIN },
  });
  return ((await response.json()) as { view: { status: AssistantStatus } }).view.status;
}

async function assistantState(page: Page): Promise<string> {
  return (await assistantStatus(page)).state;
}

test.afterEach(async ({ page }) => {
  await expect
    .poll(async () => (await assistantStatus(page)).hearingWhileThinking, { timeout: ASIDE_MS })
    .toBe(false);
  await postToService(page, '/assistant/interrupt', {});
  await expect
    .poll(async () => {
      const { state, rootTurnRunning } = await assistantStatus(page);
      return { state, rootTurnRunning };
    })
    .toEqual({ state: 'idle', rootTurnRunning: false });
});

async function openInATab(page: Page): Promise<Locator> {
  await page.setViewportSize(TAB);
  await page.route(`${E2E_ORIGIN}${TAB_PAGE}`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html><head><style>
html,body{margin:0;width:100%;height:100%;background:rgb(24, 24, 24)}
iframe{border:0;width:100%;height:100%;background:transparent;color-scheme:dark}
</style></head><body><iframe title="face" src="/assistant?theme=dark"></iframe></body></html>`,
    }),
  );
  await page.goto(TAB_PAGE);
  const canvas = page.frameLocator('iframe[title="face"]').locator('canvas').first();
  await expect(canvas).toHaveAttribute('data-renderer', 'webgl');
  return canvas;
}

async function openTheCircle(page: Page): Promise<Locator> {
  const circlePage = await page.context().newPage();
  await circlePage.clock.install();
  await circlePage.setViewportSize(CIRCLE);
  await circlePage.goto('/assistant?surface=widget&theme=dark');
  const circle = circlePage.locator('canvas').first();
  await expect(circle).toHaveAttribute('data-renderer', 'webgl');
  return circle;
}

async function latestFrameTime(page: Page): Promise<number> {
  const frames = page
    .context()
    .pages()
    .flatMap((each) => each.frames());
  return Math.max(...(await Promise.all(frames.map((frame) => frame.evaluate(() => Date.now())))));
}

async function whileTheFaceIsFrozen(canvas: Locator, check: () => Promise<void>) {
  const owner = canvas.page();
  await owner.clock.pauseAt((await latestFrameTime(owner)) + FROZEN_AHEAD_OF_EVERY_FRAME_MS);
  try {
    await check();
  } finally {
    await owner.clock.resume();
  }
}

async function nextSettledFace(page: Page, canvas: Locator, shot: string): Promise<ThinkingFace> {
  await canvas.page().clock.fastForward(SHAPE_SETTLES_MS);
  return measureThinkingFace(page, canvas, shot);
}

async function showsTheListeningLineAcross(page: Page, canvas: Locator, shot: string) {
  await expect(canvas).toHaveAttribute('data-hearing', 'true');
  await expect(canvas).toHaveAttribute('data-look', 'listening');
  await expect(canvas).toHaveAttribute('data-rest', 'figure:listening');
  await whileTheFaceIsFrozen(canvas, async () => {
    await expect
      .poll(async () => (await nextSettledFace(page, canvas, shot)).sideLit)
      .toBeGreaterThan(0);
  });
}

async function showsTheDotsAlone(page: Page, canvas: Locator, shot: string) {
  await expect(canvas).toHaveAttribute('data-hearing', 'false', { timeout: ASIDE_MS });
  await expect(canvas).toHaveAttribute('data-look', 'thinking');
  await expect(canvas).toHaveAttribute('data-rest', 'sign:thinking');
  await whileTheFaceIsFrozen(canvas, async () => {
    await expect
      .poll(async () => {
        const face = await nextSettledFace(page, canvas, shot);
        return { sideLit: face.sideLit, dots: face.ringColumns > 0 };
      })
      .toEqual({ sideLit: 0, dots: true });
  });
}

test('thinking: while the person speaks, the dots give way to the listening line alone, and come back when they stop', async ({
  page,
}) => {
  test.setTimeout(1000 * 60); // 1 min
  await page.clock.install();
  await signIn(page);
  await postToService(page, '/assistant/mute', { muted: true });
  await postToService(page, '/assistant/mute', { muted: false });
  const tab = await openInATab(page);
  const circle = await openTheCircle(page);
  await postToService(page, '/assistant/talk', { action: 'tap' });
  await postToService(page, '/assistant/simulate', {
    kind: 'say',
    text: SLOW_REQUEST,
    durationMs: 300,
  });
  await expect.poll(() => assistantState(page), { timeout: STATE_CHANGES_MS }).toBe('thinking');
  await Promise.all([
    // eslint-disable-next-line sonarjs/no-fixed-wait-in-tests -- speech inside the first seconds joins the request, so the aside must come after them
    page.waitForTimeout(JOINS_THE_REQUEST_MS),
    (async () => {
      await showsTheDotsAlone(page, tab, 'thinking-alone-tab');
      await showsTheDotsAlone(page, circle, 'thinking-alone-circle');
    })(),
  ]);
  const asideEndsAt = Date.now() + ASIDE_MS;
  await postToService(page, '/assistant/simulate', {
    kind: 'say',
    text: ASIDE_WHILE_THINKING,
    durationMs: ASIDE_MS,
  });
  await showsTheListeningLineAcross(page, circle, 'thinking-heard-circle');
  await showsTheListeningLineAcross(page, tab, 'thinking-heard-tab');
  await circle.page().close();
  await expect(tab).toHaveAttribute('data-hearing', 'false', {
    timeout: asideEndsAt - Date.now() + STATE_CHANGES_MS,
  });
  expect(await assistantState(page)).toBe('thinking');
  await showsTheDotsAlone(page, tab, 'thinking-alone-tab');
});
