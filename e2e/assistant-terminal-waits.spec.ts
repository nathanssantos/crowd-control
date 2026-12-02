import { join } from 'node:path';
import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { E2E_DIRECTORY, E2E_ORIGIN } from '../playwright.config.ts';
import { postToService, signIn } from './support.ts';

const NAME = 'Case';
const SHOTS = join(E2E_DIRECTORY, '..', 'shots', 'terminal-waits');
const FACE_PAGE = '/terminal-wait-face';
const UNLOCK_IS_OVER_MS = 1000 * 3; // 3 s
const UNLOCK_FRAMES = 4;
const THEMES = ['dark', 'light'] as const;
const BACKDROPS = { dark: 'rgb(24, 24, 24)', light: 'rgb(255, 255, 255)' };
const SURFACES = {
  tab: { query: '', viewport: { width: 340, height: 720 } },
  circle: { query: '&surface=widget', viewport: { width: 220, height: 220 } },
} as const;
const WAIT_SIGNS = {
  permission: 'lock',
  question: 'doubt',
  plan: 'magnifier',
  other: 'attention',
} as const;

const SETTLED_MS = 1000;
const UNLOCK_FRAME_MS = 120;
const OPENED_AT = new Date('2026-12-02T20:00:00.000Z');

type Theme = (typeof THEMES)[number];
type SurfaceName = keyof typeof SURFACES;

async function terminalWait(
  page: Page,
  waitingFor: keyof typeof WAIT_SIGNS | null,
  outcome?: 'allowed' | 'refused' | 'left',
) {
  await postToService(page, '/assistant/simulate', {
    kind: 'terminal_wait',
    waitingFor,
    ...(outcome === undefined ? {} : { outcome }),
  });
}

async function openFace(
  page: Page,
  { theme, surface }: { theme: Theme; surface: SurfaceName },
): Promise<FrameLocator> {
  await page.setViewportSize(SURFACES[surface].viewport);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.route(`${E2E_ORIGIN}${FACE_PAGE}`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html style="color-scheme:${theme}"><head><style>
html,body{margin:0;width:100%;height:100%;background:${BACKDROPS[theme]}}
iframe{border:0;width:100%;height:100%;background:transparent}
</style></head><body><iframe title="face" src="/assistant?theme=${theme}${SURFACES[surface].query}" allowtransparency="true"></iframe></body></html>`,
    }),
  );
  await page.clock.install({ time: OPENED_AT });
  await page.clock.pauseAt(OPENED_AT);
  await page.goto(FACE_PAGE);
  const face = page.frameLocator('iframe[title="face"]');
  await expect(face.getByRole('heading', { level: 1, name: NAME })).toBeAttached();
  await expect(face.locator('canvas').first()).toHaveAttribute('data-renderer', 'webgl');
  return face;
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await postToService(page, '/settings', { assistant: { name: NAME } });
  await terminalWait(page, null);
});

test.afterEach(async ({ page }) => {
  await terminalWait(page, null);
});

for (const theme of THEMES) {
  for (const surface of Object.keys(SURFACES) as SurfaceName[]) {
    test(`${surface}, ${theme}: each wait of the terminal rests on its own sign, never on the dots`, async ({
      page,
    }) => {
      const face = await openFace(page, { theme, surface });
      const line = face.locator('canvas').first();
      for (const [waitingFor, sign] of Object.entries(WAIT_SIGNS)) {
        await terminalWait(page, waitingFor as keyof typeof WAIT_SIGNS);
        await expect(line).toHaveAttribute('data-rest', `sign:${sign}`);
        await expect(line).toHaveAttribute('data-look', 'waiting');
        await page.clock.runFor(SETTLED_MS);
        await expect(line).toHaveAttribute('data-sign', 'drawing');
        await page.screenshot({ path: join(SHOTS, `${surface}-${theme}-${waitingFor}.png`) });
      }
    });

    test(`${surface}, ${theme}: an allowed permission opens the padlock, then the face moves on`, async ({
      page,
    }) => {
      const face = await openFace(page, { theme, surface });
      const line = face.locator('canvas').first();
      await terminalWait(page, 'permission');
      await expect(line).toHaveAttribute('data-rest', 'sign:lock');
      await page.clock.runFor(SETTLED_MS);
      await page.screenshot({ path: join(SHOTS, `${surface}-${theme}-unlock-0.png`) });
      await terminalWait(page, null, 'allowed');
      await expect(line).not.toHaveAttribute('data-rest', 'sign:lock');
      for (let frame = 1; frame <= UNLOCK_FRAMES; frame += 1) {
        await page.clock.runFor(UNLOCK_FRAME_MS);
        await expect(line).toHaveAttribute('data-showing', 'unlocked');
        await page.screenshot({
          path: join(SHOTS, `${surface}-${theme}-unlock-${String(frame)}.png`),
        });
      }
      await page.clock.runFor(UNLOCK_IS_OVER_MS);
      await expect(line).toHaveAttribute('data-showing', '');
    });
  }
}

test('a refused permission leaves the padlock without opening it', async ({ page }) => {
  const face = await openFace(page, { theme: 'dark', surface: 'tab' });
  const line = face.locator('canvas').first();
  await terminalWait(page, 'permission');
  await expect(line).toHaveAttribute('data-rest', 'sign:lock');
  await page.clock.runFor(SETTLED_MS);
  await terminalWait(page, null, 'refused');
  await expect(line).not.toHaveAttribute('data-rest', 'sign:lock');
  for (let frame = 1; frame <= UNLOCK_FRAMES; frame += 1) {
    await page.clock.runFor(UNLOCK_FRAME_MS);
    await expect(line).not.toHaveAttribute('data-showing', 'unlocked');
  }
});
