import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_ASSISTANT_SETTINGS } from '@crowd-control/protocol';
import { expect, type FrameLocator, type Locator, type Page, test } from '@playwright/test';
import { E2E_DIRECTORY, E2E_ORIGIN } from '../playwright.config.ts';
import { postToService, signIn, waitUntilAnimationsEnd } from './support.ts';

const NAME = 'Case';
const SHOTS = join(E2E_DIRECTORY, '..', 'shots', 'face');
const CIRCLE = { width: 168, height: 168 };
const SAFE_SIDE = CIRCLE.width / Math.SQRT2;
const SMALL_CONTROL_PX = 32;
const LINE_CLEARANCE_PX = 8;
const GLASS_ALPHA = 0.25;
const BACKDROPS = { dark: '#0b0d12', light: '#f4f1ea' } as const;
const REVIEW_BEFORE_SENDING = 'Revisar antes de enviar';
const FACE_FADE_CLEAR = 0.72;
const LUMINANCE_WEIGHTS = [0.2126, 0.7152, 0.0722];
const HELD_LONGER_THAN_A_TAP_MS = 400;
const WINDOW_EDGE_PX = 8;
const WIDEST_TOOLTIP_PX = 320;

test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ page }) => {
  await signIn(page);
  const response = await page.request.post(`${E2E_ORIGIN}/api/settings`, {
    headers: { origin: E2E_ORIGIN },
    data: {
      assistant: { name: NAME, autonomy: 'manual', nameWatermark: true, wakeByVoice: false },
    },
  });
  expect(response.ok()).toBe(true);
  const hungUp = await page.request.post(`${E2E_ORIGIN}/api/assistant/mute`, {
    headers: { origin: E2E_ORIGIN },
    data: { muted: true },
  });
  expect(hungUp.ok()).toBe(true);
  await page.setViewportSize(CIRCLE);
});

async function openCircle(page: Page, theme: 'dark' | 'light', backdrop: string, name = NAME) {
  await page.route(`${E2E_ORIGIN}/widget-backdrop`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html style="color-scheme:${theme}"><body style="margin:0;background:${backdrop}">
<iframe title="widget" src="/assistant?surface=widget&theme=${theme}" style="width:100vw;height:100vh;border:0;background:transparent" allowtransparency="true"></iframe>
</body></html>`,
    }),
  );
  await page.goto('/widget-backdrop');
  const widget = page.frameLocator('iframe[title="widget"]');
  await expect(widget.getByRole('heading', { level: 1, name })).toBeAttached();
  return widget;
}

async function relayPointer(widget: FrameLocator, selector: string | null) {
  await widget.locator('body').evaluate((body, target) => {
    const previous = body.ownerDocument.querySelector('[data-window-hover]');
    const next = target === null ? null : body.ownerDocument.querySelector(target);
    if (previous === next) return;
    if (previous !== null) {
      previous.removeAttribute('data-window-hover');
      for (const kind of ['pointerout', 'mouseout'] as const) {
        previous.dispatchEvent(
          new (kind === 'pointerout' ? PointerEvent : MouseEvent)(kind, {
            bubbles: true,
            relatedTarget: next,
          }),
        );
      }
    }
    if (next !== null) {
      next.setAttribute('data-window-hover', '');
      for (const kind of ['pointerover', 'mouseover', 'mousemove'] as const) {
        next.dispatchEvent(
          new (kind === 'pointerover' ? PointerEvent : MouseEvent)(kind, {
            bubbles: true,
            relatedTarget: previous,
          }),
        );
      }
    }
  }, selector);
}

function opacityOf(widget: FrameLocator) {
  return () =>
    widget.locator('[data-controls]').evaluate((element) => getComputedStyle(element).opacity);
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

async function boxesIn(scope: Locator, selectors: readonly string[]): Promise<(Box | null)[]> {
  return scope.evaluate(
    (root, wanted) =>
      wanted.map((selector) => {
        const element = root.querySelector(selector);
        if (element === null) return null;
        const rect = element.getBoundingClientRect();
        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
      }),
    selectors,
  );
}

async function parsedColors(widget: FrameLocator, colors: readonly string[]): Promise<number[][]> {
  return widget.locator('html').evaluate(
    (root, wanted) =>
      wanted.map((color) => {
        const probe = root.ownerDocument.createElement('canvas').getContext('2d');
        if (probe === null) return [0, 0, 0, 1];
        probe.clearRect(0, 0, 1, 1);
        probe.fillStyle = color;
        probe.fillRect(0, 0, 1, 1);
        const [red = 0, green = 0, blue = 0, alpha = 255] = probe.getImageData(0, 0, 1, 1).data;
        return [red, green, blue, alpha / 255];
      }),
    colors,
  );
}

function over(layer: number[], ground: number[]): number[] {
  const [red = 0, green = 0, blue = 0, alpha = 1] = layer;
  const [groundRed = 0, groundGreen = 0, groundBlue = 0] = ground;
  return [
    red * alpha + groundRed * (1 - alpha),
    green * alpha + groundGreen * (1 - alpha),
    blue * alpha + groundBlue * (1 - alpha),
  ];
}

function luminance(rgb: number[]): number {
  return rgb.slice(0, 3).reduce((sum, value, index) => {
    const channel = value / 255;
    const linear = channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    return sum + linear * (LUMINANCE_WEIGHTS[index] ?? 0);
  }, 0);
}

function contrastOver(ink: number[], ground: number[]): number {
  const fore = luminance(over(ink, ground));
  const back = luminance(ground);
  return (Math.max(fore, back) + 0.05) / (Math.min(fore, back) + 0.05);
}

async function groundUnder(
  widget: FrameLocator,
  { backdrop, backgrounds }: { backdrop: string; backgrounds: string[] },
): Promise<number[]> {
  const [behind = [0, 0, 0, 1], ...layers] = await parsedColors(widget, [backdrop, ...backgrounds]);
  return layers.reduce((ground, layer) => over(layer, ground), behind);
}

test('a circle the size of the window, with the name, the line and the state inside the safe square', async ({
  page,
}) => {
  const widget = await openCircle(page, 'dark', BACKDROPS.dark);
  await expect(widget.locator('html')).toHaveAttribute('data-surface', 'widget-compact');
  const circle = widget.locator('[data-window-drag]');
  const layout = await circle.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return {
      box: { width: box.width, height: box.height },
      radius: getComputedStyle(element).borderTopLeftRadius,
      background: getComputedStyle(element).backgroundColor,
      body: getComputedStyle(element.ownerDocument.body).backgroundColor,
    };
  });
  const parts = await boxesIn(circle, [
    '[data-status-place]',
    '[data-status-place]',
    '[data-controls]',
  ]);
  expect(layout.box).toEqual(CIRCLE);
  expect(layout.body).toBe('rgba(0, 0, 0, 0)');
  expect(layout.background).toMatch(/ 0\.25\)|, 0\.25\)/);
  const margin = (CIRCLE.width - SAFE_SIDE) / 2;
  for (const part of parts) {
    if (part === null) throw new Error('a part of the circle is missing');
    expect(part.left).toBeGreaterThanOrEqual(margin - 1);
    expect(part.right).toBeLessThanOrEqual(CIRCLE.width - margin + 1);
    expect(part.top).toBeGreaterThanOrEqual(margin - 1);
    expect(part.bottom).toBeLessThanOrEqual(CIRCLE.height - margin + 1);
    expect(Math.abs((part.left + part.right) / 2 - CIRCLE.width / 2)).toBeLessThanOrEqual(1);
  }
});

for (const side of [160, 168, 240, 480]) {
  test(`at ${String(side)} points the watermark, the line and the controls scale inside the safe square, and the controls stay small`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: side, height: side });
    const widget = await openCircle(page, 'dark', BACKDROPS.dark);
    await relayPointer(widget, 'h1');
    await expect.poll(opacityOf(widget)).toBe('1');
    await waitUntilAnimationsEnd(widget.locator('html'));
    const circleLocator = widget.locator('[data-window-drag]');
    const [controls = null, controlsTop = null] = await boxesIn(circleLocator, [
      '[data-controls]',
      '[data-controls-top]',
    ]);
    const measured = await circleLocator.evaluate((circle) => {
      const watermark = circle.querySelector('[data-watermark]');
      const range = circle.ownerDocument.createRange();
      if (watermark !== null) range.selectNodeContents(watermark);
      const letters = range.getBoundingClientRect();
      const canvas = circle.querySelector('canvas');
      return {
        circle: circle.getBoundingClientRect().width,
        watermark: {
          left: letters.left,
          right: letters.right,
          top: letters.top,
          bottom: letters.bottom,
        },
        lineHeight: canvas?.getBoundingClientRect().height ?? 0,
        buttons: Array.from(
          circle.querySelectorAll('[data-controls] button, [data-controls-top] button'),
          (button) => Math.round(button.getBoundingClientRect().height),
        ),
      };
    });
    expect(measured.circle).toBe(side);
    const margin = (side - side / Math.SQRT2) / 2;
    for (const part of [measured.watermark, controls, controlsTop]) {
      if (part === null) throw new Error('a part of the circle is missing');
      expect(part.left).toBeGreaterThanOrEqual(margin - 1);
      expect(part.right).toBeLessThanOrEqual(side - margin + 1);
      expect(part.top).toBeGreaterThanOrEqual(margin - 1);
      expect(part.bottom).toBeLessThanOrEqual(side - margin + 1);
    }
    expect(measured.lineHeight).toBeGreaterThan(side * 0.8);
    const band = controlsTop;
    const bottomBand = controls;
    if (band === null || bottomBand === null) throw new Error('a band is missing');
    expect(band.bottom).toBeLessThan(side / 2 - LINE_CLEARANCE_PX);
    expect(bottomBand.top).toBeGreaterThan(side / 2 + LINE_CLEARANCE_PX);
    expect(measured.buttons.length).toBeGreaterThan(0);
    await expect(
      widget.locator('[data-controls-top]').getByRole('button', { name: 'Abrir no Claude Code' }),
    ).toBeVisible();
    for (const height of measured.buttons) expect(height).toBeLessThanOrEqual(SMALL_CONTROL_PX);
    if (side === 240) {
      mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({
        path: join(SHOTS, `${test.info().project.name}-circle-240-pointer.png`),
      });
      await relayPointer(widget, null);
      await expect.poll(opacityOf(widget)).toBe('0');
      await waitUntilAnimationsEnd(widget.locator('html'));
      await page.screenshot({
        path: join(SHOTS, `${test.info().project.name}-circle-240-rest.png`),
      });
    }
  });
}

for (const name of [DEFAULT_ASSISTANT_SETTINGS.name, 'CASE', 'Assistenteoficial']) {
  test(`the watermark ${name} fits the safe square on one line, behind the line, quiet over both backdrops`, async ({
    page,
  }) => {
    const response = await page.request.post(`${E2E_ORIGIN}/api/settings`, {
      headers: { origin: E2E_ORIGIN },
      data: { assistant: { name } },
    });
    expect(response.ok()).toBe(true);
    for (const [theme, backdrop] of [
      ['dark', BACKDROPS.dark],
      ['dark', BACKDROPS.light],
      ['light', BACKDROPS.dark],
      ['light', BACKDROPS.light],
    ] as const) {
      const widget = await openCircle(page, theme, backdrop, name);
      const mark = await widget.locator('[data-watermark]').evaluate((element) => {
        const range = element.ownerDocument.createRange();
        range.selectNodeContents(element);
        const text = range.getBoundingClientRect();
        const lines = new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.top)))
          .size;
        const circle = element.closest('[data-window-drag]');
        return {
          left: text.left,
          right: text.right,
          lines,
          uppercase: getComputedStyle(element).textTransform,
          tint: circle === null ? 'transparent' : getComputedStyle(circle).backgroundColor,
          ink: getComputedStyle(element).color,
          belowTheLine:
            Number(getComputedStyle(element).zIndex || 0) <=
            Number(
              getComputedStyle(element.parentElement?.querySelector('canvas') ?? element).zIndex ||
                0,
            ),
        };
      });
      const [ink = []] = await parsedColors(widget, [mark.ink]);
      const ratio = contrastOver(
        ink,
        await groundUnder(widget, { backdrop, backgrounds: [mark.tint] }),
      );
      const margin = (CIRCLE.width - SAFE_SIDE) / 2;
      expect(mark.lines).toBe(1);
      expect(mark.left).toBeGreaterThanOrEqual(margin - 1);
      expect(mark.right).toBeLessThanOrEqual(CIRCLE.width - margin + 1);
      expect(mark.uppercase).toBe('uppercase');
      expect(ratio, `${name}, ${theme} over ${backdrop}`).toBeLessThan(2.5);
      test.info().annotations.push({
        type: 'contraste da marca',
        description: `${test.info().project.name} ${name} ${theme} sobre ${backdrop}: ${ratio.toFixed(2)}`,
      });
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
  });
}

async function statusOf(page: Page): Promise<{ state: string; conversation: string }> {
  const response = await page.request.get(`${E2E_ORIGIN}/api/assistant`, {
    headers: { origin: E2E_ORIGIN },
  });
  const snapshot = (await response.json()) as {
    view: { status: { state: string; conversation: string } };
  };
  const { state, conversation } = snapshot.view.status;
  return { state, conversation };
}

function maskOf(widget: FrameLocator) {
  return widget
    .locator('canvas')
    .first()
    .evaluate((canvas) => {
      const element = canvas.parentElement;
      if (element === null) return { settled: false, mask: '', sign: '', rest: '' };
      const style = getComputedStyle(element);
      return {
        settled: element.getAnimations().length === 0,
        mask: style.maskImage || style.getPropertyValue('-webkit-mask-image'),
        sign: canvas.dataset.sign ?? '',
        rest: canvas.dataset.rest ?? '',
      };
    });
}

const NARROW = /30%.*72%/;
const WIDE = /75%.*100%/;

test('the mask follows what the canvas draws: narrow for the line, asleep and in the open conversation', async ({
  page,
}) => {
  const widget = await openCircle(page, 'dark', BACKDROPS.dark);
  await expect
    .poll(async () => {
      const now = await maskOf(widget);
      return now.settled && now.sign === 'none' && NARROW.test(now.mask) ? now.rest : '';
    })
    .toBe('line:still');
  await postToService(page, '/assistant/talk', { action: 'tap' });
  await postToService(page, '/assistant/simulate', {
    kind: 'say',
    text: 'qual o seu humor',
    durationMs: 150,
  });
  await expect
    .poll(async () => statusOf(page), { timeout: 15_000 })
    .toEqual({ state: 'idle', conversation: 'open' });
  await expect
    .poll(async () => {
      const now = await maskOf(widget);
      return now.settled && now.sign === 'none' && NARROW.test(now.mask) ? now.rest : '';
    })
    .toBe('line');
});

test('in the open conversation, a sign opens the mask with a short transition and closes it again', async ({
  page,
}) => {
  const widget = await openCircle(page, 'dark', BACKDROPS.dark);
  await postToService(page, '/assistant/talk', { action: 'tap' });
  await postToService(page, '/assistant/simulate', {
    kind: 'say',
    text: 'qual o seu humor',
    durationMs: 150,
  });
  await expect
    .poll(async () => statusOf(page), { timeout: 15_000 })
    .toEqual({ state: 'idle', conversation: 'open' });
  await expect
    .poll(async () => {
      const now = await maskOf(widget);
      return now.settled && NARROW.test(now.mask);
    })
    .toBe(true);
  const markSign = (drawing: boolean) =>
    widget
      .locator('canvas')
      .first()
      .evaluate((canvas, on) => {
        const element = canvas.parentElement;
        if (element === null) return [];
        const standIn = element.querySelector('canvas[data-stand-in]');
        if (on && standIn === null) {
          const sign = element.ownerDocument.createElement('canvas');
          sign.dataset.standIn = '';
          sign.dataset.sign = 'drawing';
          element.append(sign);
        }
        if (!on) standIn?.remove();
        getComputedStyle(element).getPropertyValue('--line-fade-solid');
        return element
          .getAnimations()
          .map((animation) =>
            animation instanceof CSSTransition ? animation.transitionProperty : 'other',
          );
      }, drawing);
  expect(await markSign(true)).toEqual(
    expect.arrayContaining(['--line-fade-solid', '--line-fade-clear']),
  );
  await expect
    .poll(async () => {
      const now = await maskOf(widget);
      return now.settled && WIDE.test(now.mask);
    })
    .toBe(true);
  expect(await markSign(false)).toEqual(
    expect.arrayContaining(['--line-fade-solid', '--line-fade-clear']),
  );
  await expect
    .poll(async () => {
      const now = await maskOf(widget);
      return now.settled && NARROW.test(now.mask);
    })
    .toBe(true);
});

test('with reduced motion, the mask of a drawn sign changes at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const widget = await openCircle(page, 'dark', BACKDROPS.dark);
  await postToService(page, '/assistant/talk', { action: 'tap' });
  await postToService(page, '/assistant/simulate', {
    kind: 'say',
    text: 'qual o seu humor',
    durationMs: 150,
  });
  await expect
    .poll(async () => statusOf(page), { timeout: 15_000 })
    .toEqual({ state: 'idle', conversation: 'open' });
  await expect.poll(async () => NARROW.test((await maskOf(widget)).mask)).toBe(true);
  const changed = await widget
    .locator('canvas')
    .first()
    .evaluate((canvas) => {
      const element = canvas.parentElement;
      if (element === null) return { running: -1, mask: '' };
      const sign = element.ownerDocument.createElement('canvas');
      sign.dataset.sign = 'drawing';
      element.append(sign);
      const style = getComputedStyle(element);
      return {
        running: element.getAnimations().length,
        mask: style.maskImage || style.getPropertyValue('-webkit-mask-image'),
      };
    });
  expect(changed.running).toBe(0);
  expect(changed.mask).toMatch(/75%.*100%/);
});

test('the controls come with the pointer the window relays, leave with it, and show for the keyboard', async ({
  page,
}) => {
  const widget = await openCircle(page, 'dark', BACKDROPS.dark);
  const opacity = opacityOf(widget);
  await expect.poll(opacity).toBe('0');
  await expect(widget.locator('[data-mode-mark]')).toHaveCount(0);
  await relayPointer(widget, 'h1');
  await expect.poll(opacity).toBe('1');
  await relayPointer(widget, '[data-controls] button[aria-label="Ligação"] svg');
  await expect(widget.getByRole('tooltip')).toHaveText('Ligar');
  const hovered = await widget
    .getByRole('button', { name: 'Ligação' })
    .evaluate((button) => getComputedStyle(button).backgroundColor);
  expect(hovered).not.toBe('rgba(0, 0, 0, 0)');
  await relayPointer(widget, null);
  await expect.poll(opacity).toBe('0');
  await page.keyboard.press(test.info().project.name === 'webkit' ? 'Alt+Tab' : 'Tab');
  await expect.poll(opacity).toBe('1');
});

async function serviceStatus(page: Page) {
  const answer = await page.request.get(`${E2E_ORIGIN}/api/assistant`, {
    headers: { origin: E2E_ORIGIN },
  });
  return ((await answer.json()) as { view: { status: { state: string; conversation: string } } })
    .view.status;
}

async function speakAStory(page: Page) {
  if ((await serviceStatus(page)).conversation !== 'open') {
    await postToService(page, '/assistant/talk', { action: 'tap' });
  }
  await postToService(page, '/assistant/simulate', {
    kind: 'say',
    text: 'conta uma história',
    durationMs: 150,
  });
  await expect.poll(async () => (await serviceStatus(page)).state).toBe('speaking');
}

async function tabTo(page: Page, widget: FrameLocator, label: string) {
  const tab = test.info().project.name === 'webkit' ? 'Alt+Tab' : 'Tab';
  const focusedLabel = () =>
    widget
      .locator('html')
      .evaluate((root) => root.ownerDocument.activeElement?.getAttribute('aria-label') ?? null);
  await expect
    .poll(
      async () => {
        if ((await focusedLabel()) === label) return label;
        await page.keyboard.press(tab);
        return focusedLabel();
      },
      { intervals: [0], timeout: 5000 },
    )
    .toBe(label);
}

for (const side of [168, 300]) {
  test(`at ${String(side)} points the circle shows Calar after wake listening, off at rest, and it silences the voice by click and by keyboard`, async ({
    page,
  }) => {
    mkdirSync(SHOTS, { recursive: true });
    const engine = test.info().project.name;
    await page.setViewportSize({ width: side, height: side });
    await postToService(page, '/settings', { assistant: { voiceOn: true, speechVolume: 0.8 } });
    for (const theme of ['dark', 'light'] as const) {
      const widget = await openCircle(page, theme, BACKDROPS[theme]);
      await relayPointer(widget, 'h1');
      await expect.poll(opacityOf(widget)).toBe('1');
      await waitUntilAnimationsEnd(widget.locator('html'));
      const row = widget.locator('[data-controls]');
      expect(
        await row
          .locator('button')
          .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label'))),
      ).toEqual(['Ligação', `Escutar o "Ei ${NAME}"`, 'Calar', 'Voz']);
      const stop = row.getByRole('button', { name: 'Calar' });
      await expect(stop).toBeDisabled();
      const geometry = await widget.locator('[data-window-drag]').evaluate((circle) => {
        const box = (element: Element) => {
          const rect = element.getBoundingClientRect();
          return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
        };
        const heights = Array.from(
          circle.querySelectorAll('[data-controls] button, [data-controls-top] button'),
          (button) => button.getBoundingClientRect().height,
        );
        const bottomButtons = Array.from(circle.querySelectorAll('[data-controls] button'), box);
        const top = circle.querySelector('[data-controls-top]');
        return { heights, bottomButtons, top: top === null ? null : box(top) };
      });
      const centre = side / 2;
      for (const button of geometry.bottomButtons) {
        for (const [x, y] of [
          [button.left, button.top],
          [button.right, button.top],
          [button.left, button.bottom],
          [button.right, button.bottom],
        ] as const) {
          expect(Math.hypot(x - centre, y - centre)).toBeLessThanOrEqual(centre);
        }
      }
      expect(new Set(geometry.heights).size).toBe(1);
      if (geometry.top === null) throw new Error('the top row is missing');
      expect(Math.abs((geometry.top.left + geometry.top.right) / 2 - centre)).toBeLessThanOrEqual(
        1,
      );
      await page.screenshot({
        path: join(SHOTS, `${engine}-circle-stop-${String(side)}-${theme}-rest.png`),
      });

      await speakAStory(page);
      await expect(stop).toBeEnabled();
      await page.screenshot({
        path: join(SHOTS, `${engine}-circle-stop-${String(side)}-${theme}-speaking.png`),
      });
      await stop.click();
      await expect(widget.getByRole('status')).toContainText(/Pronto|Em conversa, pode falar/);
      expect((await serviceStatus(page)).state).not.toBe('speaking');
      await expect(stop).toBeDisabled();

      await speakAStory(page);
      await openCircle(page, theme, BACKDROPS[theme]);
      await tabTo(page, widget, 'Calar');
      await expect.poll(opacityOf(widget)).toBe('1');
      const ring = await stop.evaluate((button) => {
        const style = getComputedStyle(button);
        const rect = button.getBoundingClientRect();
        const reach =
          Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset);
        return {
          style: style.outlineStyle,
          width: style.outlineWidth,
          corners: [
            [rect.left - reach, rect.top - reach],
            [rect.right + reach, rect.top - reach],
            [rect.left - reach, rect.bottom + reach],
            [rect.right + reach, rect.bottom + reach],
          ],
        };
      });
      expect(ring.style).toBe('solid');
      expect(ring.width).toBe('2px');
      for (const [x = 0, y = 0] of ring.corners) {
        expect(Math.hypot(x - centre, y - centre)).toBeLessThanOrEqual(centre);
      }
      await waitUntilAnimationsEnd(widget.locator('html'));
      await page.screenshot({
        path: join(SHOTS, `${engine}-circle-stop-${String(side)}-${theme}-focus.png`),
      });
      await page.keyboard.press('Enter');
      await expect(widget.getByRole('status')).toContainText(/Pronto|Em conversa, pode falar/);
      expect((await serviceStatus(page)).state).not.toBe('speaking');
      await postToService(page, '/assistant/mute', { muted: true });
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
  });
}

for (const side of [168, 300]) {
  test(`at ${String(side)} points, the call button takes the colour of the open call while held, and goes back on release`, async ({
    page,
  }) => {
    mkdirSync(SHOTS, { recursive: true });
    const engine = test.info().project.name;
    await page.setViewportSize({ width: side, height: side });
    for (const theme of ['dark', 'light'] as const) {
      const widget = await openCircle(page, theme, BACKDROPS[theme]);
      await relayPointer(widget, 'h1');
      await expect.poll(opacityOf(widget)).toBe('1');
      const call = widget.locator('[data-controls]').getByRole('button', { name: 'Ligação' });
      const settledColor = () =>
        call.evaluate((button) =>
          button.getAnimations().length === 0 ? getComputedStyle(button).color : '',
        );
      const colorOf = async () => {
        await expect.poll(settledColor).not.toBe('');
        return settledColor();
      };
      await expect(call).toHaveAttribute('aria-pressed', 'false');
      const resting = await colorOf();
      await postToService(page, '/assistant/talk', { action: 'tap' });
      await expect(call).toHaveAttribute('aria-pressed', 'true');
      const openCall = await colorOf();
      await postToService(page, '/assistant/talk', { action: 'tap' });
      await expect(call).toHaveAttribute('aria-pressed', 'false');
      expect(openCall).not.toBe(resting);

      await postToService(page, '/assistant/talk', { action: 'press' });
      await expect(call).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(colorOf).toBe(openCall);
      await waitUntilAnimationsEnd(widget.locator('html'));
      await page.screenshot({
        path: join(SHOTS, `${engine}-circle-call-held-${String(side)}-${theme}.png`),
      });
      // eslint-disable-next-line sonarjs/no-fixed-wait-in-tests -- holding longer than a tap is the behaviour under test
      await page.waitForTimeout(HELD_LONGER_THAN_A_TAP_MS);
      await postToService(page, '/assistant/talk', { action: 'release' });
      await expect.poll(async () => (await serviceStatus(page)).conversation).toBe('asleep');
      await expect(call).toHaveAttribute('aria-pressed', 'false');
      await expect.poll(colorOf).toBe(resting);
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
  });
}

interface TooltipPlace {
  label: string;
  row: 'top' | 'bottom';
  text: string;
  widest: string;
  button: { top: number; bottom: number };
  tooltip: { left: number; right: number; top: number; bottom: number };
}

async function enabledLabelsOf(widget: FrameLocator, row: string): Promise<string[]> {
  return widget
    .locator(`${row} button`)
    .evaluateAll((buttons) =>
      buttons
        .filter((button) => !(button as HTMLButtonElement).disabled)
        .map((button) => button.getAttribute('aria-label') ?? ''),
    );
}

async function tooltipPlaceOf(
  widget: FrameLocator,
  { label, row }: { label: string; row: 'top' | 'bottom' },
): Promise<TooltipPlace> {
  const tooltip = widget.locator('[role="tooltip"][data-side]:not([data-state="closed"])');
  await expect(tooltip).toBeVisible();
  await waitUntilAnimationsEnd(widget.locator('html'));
  return widget.locator('html').evaluate(
    (root, wanted) => {
      const document = root.ownerDocument;
      const button = document.querySelector(`button[aria-label="${CSS.escape(wanted.label)}"]`);
      const content = document.querySelector(
        '[role="tooltip"][data-side]:not([data-state="closed"])',
      );
      if (button === null || content === null) throw new Error('no tooltip open');
      const near = button.getBoundingClientRect();
      const far = content.getBoundingClientRect();
      return {
        ...wanted,
        text: content.textContent,
        widest: getComputedStyle(content).maxWidth,
        button: { top: near.top, bottom: near.bottom },
        tooltip: { left: far.left, right: far.right, top: far.top, bottom: far.bottom },
      };
    },
    { label, row },
  );
}

function expectInsideTheWindowOnItsSide(place: TooltipPlace, side: number): void {
  const where = `${place.label} (${place.text})`;
  expect(place.tooltip.left, where).toBeGreaterThanOrEqual(0);
  expect(place.tooltip.top, where).toBeGreaterThanOrEqual(0);
  expect(place.tooltip.right, where).toBeLessThanOrEqual(side);
  expect(place.tooltip.bottom, where).toBeLessThanOrEqual(side);
  if (place.row === 'top')
    expect(place.tooltip.top, where).toBeGreaterThanOrEqual(place.button.bottom);
  else expect(place.tooltip.bottom, where).toBeLessThanOrEqual(place.button.top);
  expect(place.text, where).not.toMatch(/\.$/);
  expect(Number.parseFloat(place.widest), where).toBeLessThanOrEqual(
    Math.min(side - WINDOW_EDGE_PX * 2, WIDEST_TOOLTIP_PX),
  );
}

const CAPTURED_SIDES = new Set([168, 300]);
const PENDING_TOOLTIPS = {
  'Mandar agora': 'Mandar agora (Enter)',
  'Cancelar o pedido': 'Cancelar (Esc)',
} as const;

for (const side of [160, 168, 240, 300, 480]) {
  test(`at ${String(side)} points, every circle tooltip is short, inside the window, below the top row and above the bottom row`, async ({
    page,
  }) => {
    mkdirSync(SHOTS, { recursive: true });
    const engine = test.info().project.name;
    await page.setViewportSize({ width: side, height: side });
    const themes = CAPTURED_SIDES.has(side) ? (['dark', 'light'] as const) : (['dark'] as const);
    for (const theme of themes) {
      const widget = await openCircle(page, theme, BACKDROPS[theme]);
      const rows = [
        { row: 'top' as const, labels: await enabledLabelsOf(widget, '[data-controls-top]') },
        { row: 'bottom' as const, labels: await enabledLabelsOf(widget, '[data-controls]') },
      ];
      expect(rows.map(({ labels }) => labels.length)).toEqual([4, 3]);
      for (const { row, labels } of rows) {
        for (const label of labels) {
          await tabTo(page, widget, label);
          const place = await tooltipPlaceOf(widget, { label, row });
          expectInsideTheWindowOnItsSide(place, side);
          if (label === labels[0] && CAPTURED_SIDES.has(side)) {
            await page.screenshot({
              path: join(SHOTS, `${engine}-circle-tooltip-${String(side)}-${theme}-${row}.png`),
            });
          }
        }
      }
      await speakAStory(page);
      await tabTo(page, widget, 'Calar');
      const stop = await tooltipPlaceOf(widget, { label: 'Calar', row: 'bottom' });
      expect(stop.text).toBe('Calar');
      expectInsideTheWindowOnItsSide(stop, side);
      await postToService(page, '/assistant/mute', { muted: true });
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
  });
}

test('the page lets the glass show: no layer paints more than the light tint, the line and the watermark read, and the icons read on their halo', async ({
  page,
}) => {
  mkdirSync(SHOTS, { recursive: true });
  const engine = test.info().project.name;
  for (const theme of ['dark', 'light'] as const) {
    for (const backdrop of Object.values(BACKDROPS)) {
      const widget = await openCircle(page, theme, backdrop);
      await relayPointer(widget, 'h1');
      await expect.poll(opacityOf(widget)).toBe('1');
      await waitUntilAnimationsEnd(widget.locator('html'));
      const painted = await widget.locator('[data-window-drag]').evaluate((circle) => {
        const layersAbove = (element: Element): Element[] => {
          const chain: Element[] = [];
          for (let at: Element | null = element; at !== null; at = at.parentElement)
            chain.unshift(at);
          return chain;
        };
        const backgroundsAbove = (element: Element) =>
          layersAbove(element).map((layer) => getComputedStyle(layer).backgroundColor);
        const haloColorOf = (element: Element) => {
          const halo = document.createElement('span');
          halo.style.color = 'var(--color-canvas)';
          element.append(halo);
          const color = getComputedStyle(halo).color;
          halo.remove();
          return color;
        };
        const canvas = circle.querySelector('canvas');
        const watermark = circle.querySelector('[data-watermark]');
        const icon = circle.querySelector('[data-controls] button');
        if (canvas === null || watermark === null || icon === null)
          throw new Error('circle not drawn');
        const accent = document.createElement('span');
        accent.style.color = 'var(--color-accent)';
        circle.append(accent);
        const accentColor = getComputedStyle(accent).color;
        accent.remove();
        const restingLayers = layersAbove(canvas).filter(
          (layer) =>
            !layer.matches(
              '[data-controls], [data-controls] *, [data-controls-top], [data-controls-top] *',
            ),
        );
        return {
          resting: restingLayers.map((layer) => getComputedStyle(layer).backgroundColor),
          line: { ink: accentColor, backgrounds: backgroundsAbove(canvas) },
          watermark: {
            ink: getComputedStyle(watermark).color,
            backgrounds: backgroundsAbove(watermark),
          },
          icon: { ink: getComputedStyle(icon).color, halo: haloColorOf(icon) },
          halo: getComputedStyle(icon.querySelector('svg') ?? icon).filter,
        };
      });
      const contrastOf = async ({ ink, backgrounds }: { ink: string; backgrounds: string[] }) => {
        const [parsedInk = []] = await parsedColors(widget, [ink]);
        return contrastOver(parsedInk, await groundUnder(widget, { backdrop, backgrounds }));
      };
      const [iconInk = [], iconHalo = []] = await parsedColors(widget, [
        painted.icon.ink,
        painted.icon.halo,
      ]);
      const read = {
        heaviest: Math.max(
          ...(await parsedColors(widget, painted.resting)).map((color) => color[3] ?? 0),
        ),
        line: await contrastOf(painted.line),
        watermark: await contrastOf(painted.watermark),
        icon: contrastOver(iconInk, iconHalo),
        halo: painted.halo,
      };
      const where = `${engine}, ${theme} over ${backdrop}`;
      test.info().annotations.push({
        type: 'contraste no vidro',
        description: `${where}: linha ${read.line.toFixed(2)}, marca ${read.watermark.toFixed(2)}, ícone ${read.icon.toFixed(2)}, camada mais opaca ${read.heaviest.toFixed(2)}`,
      });
      expect(read.heaviest, where).toBeLessThanOrEqual(GLASS_ALPHA + 0.01);
      expect(read.halo, where).toContain('drop-shadow');
      expect(read.icon, where).toBeGreaterThanOrEqual(3);
      expect(read.line, where).toBeGreaterThan(read.watermark);
      const name = `${engine}-${theme}-circle-on-${backdrop.slice(1)}`;
      await page.screenshot({ path: join(SHOTS, `${name}-pointer.png`) });
      await relayPointer(widget, null);
      await expect.poll(opacityOf(widget)).toBe('0');
      await waitUntilAnimationsEnd(widget.locator('html'));
      await page.screenshot({ path: join(SHOTS, `${name}-rest.png`) });
      await page.request.post(`${E2E_ORIGIN}/api/settings`, {
        headers: { origin: E2E_ORIGIN },
        data: { assistant: { nameWatermark: false } },
      });
      await expect(widget.locator('[data-watermark]')).toHaveCount(0);
      await waitUntilAnimationsEnd(widget.locator('html'));
      await page.screenshot({ path: join(SHOTS, `${name}-rest-without-the-name.png`) });
      await page.request.post(`${E2E_ORIGIN}/api/settings`, {
        headers: { origin: E2E_ORIGIN },
        data: { assistant: { nameWatermark: true } },
      });
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
  }
});

async function pendingRequestOf(page: Page): Promise<unknown> {
  const answer = await page.request.get(`${E2E_ORIGIN}/api/assistant`, {
    headers: { origin: E2E_ORIGIN },
  });
  return ((await answer.json()) as { view: { status: { pendingRequest: unknown } } }).view.status
    .pendingRequest;
}

async function personSaid(page: Page, text: string): Promise<boolean> {
  const answer = await page.request.get(`${E2E_ORIGIN}/api/assistant`, {
    headers: { origin: E2E_ORIGIN },
  });
  const { view } = (await answer.json()) as {
    view: { captions: { role: string; text: string }[] };
  };
  return view.captions.some((caption) => caption.role === 'person' && caption.text === text);
}

async function backgroundsOf(widget: FrameLocator, selectors: readonly string[]) {
  return widget.locator('html').evaluate(
    (root, wanted) =>
      wanted.map((selector) => {
        const element = root.ownerDocument.querySelector(selector);
        return element === null ? 'missing' : getComputedStyle(element).backgroundColor;
      }),
    selectors,
  );
}

function expectInsideTheCircle(corners: readonly (readonly number[])[], centre: number): void {
  for (const [x = 0, y = 0] of corners) {
    expect(Math.hypot(x - centre, y - centre)).toBeLessThanOrEqual(centre);
  }
}

async function cornersOf(button: Locator, withTheRing: boolean) {
  return button.evaluate((element, ring) => {
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    const reach = ring
      ? Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset)
      : 0;
    return {
      outline: style.outlineStyle,
      width: rect.width,
      height: rect.height,
      corners: [
        [rect.left - reach, rect.top - reach],
        [rect.right + reach, rect.top - reach],
        [rect.left - reach, rect.bottom + reach],
        [rect.right + reach, rect.bottom + reach],
      ],
    };
  }, withTheRing);
}

async function voiceSettingsOf(page: Page) {
  const answer = await page.request.get(`${E2E_ORIGIN}/api/assistant`, {
    headers: { origin: E2E_ORIGIN },
  });
  return ((await answer.json()) as { settings: { voiceOn: boolean; speechVolume: number } })
    .settings;
}

for (const side of [168, 300]) {
  test(`at ${String(side)} points, the voice switch closes the bottom row, turns the voice off and on by click and keyboard, keeps the volume and reaches the tab`, async ({
    page,
  }) => {
    mkdirSync(SHOTS, { recursive: true });
    const engine = test.info().project.name;
    const centre = side / 2;
    const margin = (side - side / Math.SQRT2) / 2;
    await page.setViewportSize({ width: side, height: side });
    await postToService(page, '/settings', { assistant: { voiceOn: true, speechVolume: 0.8 } });
    try {
      for (const theme of ['dark', 'light'] as const) {
        const widget = await openCircle(page, theme, BACKDROPS[theme]);
        await relayPointer(widget, 'h1');
        await expect.poll(opacityOf(widget)).toBe('1');
        await waitUntilAnimationsEnd(widget.locator('html'));
        const row = widget.locator('[data-controls]');
        const speaker = row.getByRole('switch', { name: 'Voz' });
        await expect(speaker).toHaveAttribute('aria-checked', 'true');
        const geometry = await widget.locator('[data-window-drag]').evaluate((circle) => {
          const box = (element: Element) => {
            const rect = element.getBoundingClientRect();
            return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
          };
          const bottom = circle.querySelector('[data-controls]');
          const top = circle.querySelector('[data-controls-top]');
          return {
            bottom: bottom === null ? null : box(bottom),
            top: top === null ? null : box(top),
            sizes: Array.from(
              circle.querySelectorAll('[data-controls] button, [data-controls-top] button'),
              (button) => {
                const rect = button.getBoundingClientRect();
                return `${String(rect.width)}x${String(rect.height)}`;
              },
            ),
          };
        });
        if (geometry.bottom === null || geometry.top === null) throw new Error('a row is missing');
        for (const band of [geometry.bottom, geometry.top]) {
          expect(band.left).toBeGreaterThanOrEqual(margin - 1);
          expect(band.right).toBeLessThanOrEqual(side - margin + 1);
          expect(Math.abs((band.left + band.right) / 2 - centre)).toBeLessThanOrEqual(1);
        }
        expect(geometry.sizes).toHaveLength(8);
        expect(new Set(geometry.sizes).size).toBe(1);
        test.info().annotations.push({
          type: 'circle rows',
          description: `${engine} ${String(side)} ${theme}: ${JSON.stringify(geometry)}`,
        });
        const drawingOf = async () => speaker.locator('svg').innerHTML();
        const voiceOnDrawing = await drawingOf();
        await page.screenshot({
          path: join(SHOTS, `${engine}-circle-voice-${String(side)}-${theme}-on.png`),
        });

        await speaker.click();
        await expect.poll(async () => (await voiceSettingsOf(page)).voiceOn).toBe(false);
        expect((await voiceSettingsOf(page)).speechVolume).toBeCloseTo(0.8);
        await expect(speaker).toHaveAttribute('aria-checked', 'false');
        expect(await drawingOf()).not.toBe(voiceOnDrawing);
        await relayPointer(widget, 'h1');
        await waitUntilAnimationsEnd(widget.locator('html'));
        await page.screenshot({
          path: join(SHOTS, `${engine}-circle-voice-${String(side)}-${theme}-off.png`),
        });

        const tab = await page.context().newPage();
        await tab.goto(`/assistant?theme=${theme}`);
        const tabSpeaker = tab.getByRole('switch', { name: 'Voz' });
        await expect(tabSpeaker).toHaveAttribute('aria-checked', 'false');
        await tabSpeaker.click();
        await expect(speaker).toHaveAttribute('aria-checked', 'true');
        expect(await drawingOf()).toBe(voiceOnDrawing);
        await tab.close();

        await openCircle(page, theme, BACKDROPS[theme]);
        await tabTo(page, widget, 'Voz');
        await expect.poll(opacityOf(widget)).toBe('1');
        await waitUntilAnimationsEnd(widget.locator('html'));
        const ring = await cornersOf(speaker, true);
        expect(ring.outline).toBe('solid');
        expectInsideTheCircle(ring.corners, centre);
        await page.screenshot({
          path: join(SHOTS, `${engine}-circle-voice-${String(side)}-${theme}-focus.png`),
        });
        await page.keyboard.press('Space');
        await expect.poll(async () => (await voiceSettingsOf(page)).voiceOn).toBe(false);
        await expect(speaker).toHaveAttribute('aria-checked', 'false');
        await expect(speaker).toBeFocused();
        await page.keyboard.press('Enter');
        await expect.poll(async () => (await voiceSettingsOf(page)).voiceOn).toBe(true);
        await expect(speaker).toHaveAttribute('aria-checked', 'true');
        expect((await voiceSettingsOf(page)).speechVolume).toBeCloseTo(0.8);
        await page.unrouteAll({ behavior: 'ignoreErrors' });
      }
    } finally {
      await postToService(page, '/settings', { assistant: { voiceOn: true } });
    }
  });
}

async function reviewsBeforeSending(page: Page): Promise<boolean> {
  const answer = await page.request.get(`${E2E_ORIGIN}/api/assistant`, {
    headers: { origin: E2E_ORIGIN },
  });
  return ((await answer.json()) as { settings: { reviewBeforeSending: boolean } }).settings
    .reviewBeforeSending;
}

for (const side of [168, 300]) {
  test(`at ${String(side)} points, review before sending closes the top row inside the circle, switches by click and keyboard, and reaches the tab`, async ({
    page,
  }) => {
    mkdirSync(SHOTS, { recursive: true });
    const engine = test.info().project.name;
    const centre = side / 2;
    await page.setViewportSize({ width: side, height: side });
    await postToService(page, '/settings', { assistant: { reviewBeforeSending: false } });
    try {
      for (const theme of ['dark', 'light'] as const) {
        const widget = await openCircle(page, theme, BACKDROPS[theme]);
        await relayPointer(widget, 'h1');
        await expect.poll(opacityOf(widget)).toBe('1');
        await waitUntilAnimationsEnd(widget.locator('html'));
        const top = widget.locator('[data-controls-top]');
        const review = top.getByRole('switch', { name: REVIEW_BEFORE_SENDING });
        await expect(review).toHaveAttribute('aria-checked', 'false');
        expect(
          await top
            .locator('button')
            .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label'))),
        ).toHaveLength(4);
        await expect(top.locator('button').last()).toHaveAccessibleName(REVIEW_BEFORE_SENDING);
        const corners = await review.evaluate((button) => {
          const rect = button.getBoundingClientRect();
          return [
            [rect.left, rect.top],
            [rect.right, rect.top],
            [rect.left, rect.bottom],
            [rect.right, rect.bottom],
          ];
        });
        for (const [x = 0, y = 0] of corners) {
          expect(Math.hypot(x - centre, y - centre)).toBeLessThanOrEqual(centre);
        }
        const drawingOf = async () => review.locator('svg').innerHTML();
        const offDrawing = await drawingOf();
        await page.screenshot({
          path: join(SHOTS, `${engine}-circle-review-${String(side)}-${theme}-off.png`),
        });

        await review.click();
        await expect.poll(() => reviewsBeforeSending(page)).toBe(true);
        await expect(review).toHaveAttribute('aria-checked', 'true');
        expect(await drawingOf()).not.toBe(offDrawing);
        await relayPointer(widget, 'h1');
        await waitUntilAnimationsEnd(widget.locator('html'));
        await page.screenshot({
          path: join(SHOTS, `${engine}-circle-review-${String(side)}-${theme}-on.png`),
        });

        const tab = await page.context().newPage();
        await tab.goto(`/assistant?theme=${theme}`);
        const tabReview = tab.getByRole('switch', { name: REVIEW_BEFORE_SENDING });
        await expect(tabReview).toHaveAttribute('aria-checked', 'true');
        await tabReview.click();
        await expect(review).toHaveAttribute('aria-checked', 'false');
        expect(await drawingOf()).toBe(offDrawing);
        await tab.close();

        await openCircle(page, theme, BACKDROPS[theme]);
        await tabTo(page, widget, REVIEW_BEFORE_SENDING);
        await expect.poll(opacityOf(widget)).toBe('1');
        await page.keyboard.press('Space');
        await expect.poll(() => reviewsBeforeSending(page)).toBe(true);
        await expect(review).toBeFocused();
        await page.keyboard.press('Enter');
        await expect.poll(() => reviewsBeforeSending(page)).toBe(false);
        await page.unrouteAll({ behavior: 'ignoreErrors' });
      }
    } finally {
      await postToService(page, '/settings', { assistant: { reviewBeforeSending: false } });
    }
  });
}

for (const side of [168, 300]) {
  test(`at ${String(side)} points, also open in Claude Code, the circle shows the terminal like the other surfaces and asks the larger window for its command`, async ({
    page,
  }) => {
    mkdirSync(SHOTS, { recursive: true });
    const engine = test.info().project.name;
    const centre = side / 2;
    await page.setViewportSize({ width: side, height: side });
    const windowAsks: unknown[] = [];
    await page.route(`${E2E_ORIGIN}/api/terminals/terminal-x`, (route) =>
      route.fulfill({
        json: { terminalId: 'terminal-x', command: 'claude --resume s1', directory: '/dev/shop' },
      }),
    );
    await page.route(`${E2E_ORIGIN}/api/assistant/window`, async (route) => {
      windowAsks.push(route.request().postDataJSON());
      await route.fulfill({ status: 204 });
    });
    await postToService(page, '/assistant/simulate', {
      kind: 'hand_over',
      terminalId: 'terminal-x',
    });
    try {
      for (const theme of ['dark', 'light'] as const) {
        windowAsks.length = 0;
        const widget = await openCircle(page, theme, BACKDROPS[theme]);
        await relayPointer(widget, 'h1');
        await expect.poll(opacityOf(widget)).toBe('1');
        const top = widget.locator('[data-controls-top]');
        const show = top.getByRole('button', { name: 'Mostrar o terminal' });
        await expect(show).toBeEnabled();
        await expect(top.getByRole('button', { name: 'Abrir no Claude Code' })).toHaveCount(0);
        await tabTo(page, widget, 'Mostrar o terminal');
        const place = await tooltipPlaceOf(widget, { label: 'Mostrar o terminal', row: 'top' });
        expect(place.text).toBe('Aberta no Claude Code');
        expectInsideTheWindowOnItsSide(place, side);
        const ring = await cornersOf(show, true);
        expect(ring.outline).toBe('solid');
        expectInsideTheCircle(ring.corners, centre);
        await page.screenshot({
          path: join(SHOTS, `${engine}-circle-handed-over-${String(side)}-${theme}.png`),
        });
        await page.keyboard.press('Enter');
        await expect
          .poll(() => windowAsks)
          .toEqual([{ visible: true, format: 'window', action: 'open_in_claude_code' }]);
        await relayPointer(widget, 'h1');
        await show.click();
        await expect.poll(() => windowAsks).toHaveLength(2);
      }
    } finally {
      await postToService(page, '/assistant/simulate', { kind: 'hand_over', terminalId: null });
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
  });
}

const PENDING_WAITS_MS = 1000 * 10; // 10 s
const PENDING_TIME_LEFT = ['pending-request-countdown', 'pending-request-ring'];

for (const side of [168, 300]) {
  test(`at ${String(side)} points, the request waiting shows send and cancel as the buttons of the rows, with no background, and both work by click and keyboard`, async ({
    page,
  }) => {
    mkdirSync(SHOTS, { recursive: true });
    const engine = test.info().project.name;
    const centre = side / 2;
    await page.setViewportSize({ width: side, height: side });
    await postToService(page, '/settings', {
      assistant: { projectRequestDelayMs: PENDING_WAITS_MS },
    });
    await postToService(page, '/assistant/conversation', {
      project: { sessionId: 'scripted-vscode' },
    });
    try {
      for (const theme of ['dark', 'light'] as const) {
        const widget = await openCircle(page, theme, BACKDROPS[theme]);
        await relayPointer(widget, 'h1');
        await expect.poll(opacityOf(widget)).toBe('1');
        await waitUntilAnimationsEnd(widget.locator('html'));
        const [rowBackground = '', rowButtonBackground = ''] = await backgroundsOf(widget, [
          '[data-controls]',
          '[data-controls] button',
        ]);
        const { width, height } = await cornersOf(
          widget.locator('[data-controls] button').first(),
          false,
        );
        const rowButtonBox = { width, height };
        await relayPointer(widget, null);

        const sent = `manda o relatório ${theme}`;
        await postToService(page, '/assistant/simulate', { kind: 'pending_request', text: sent });
        const send = widget.getByRole('button', { name: 'Mandar agora' });
        const cancel = widget.getByRole('button', { name: 'Cancelar o pedido' });
        await expect(send).toBeVisible();
        await waitUntilAnimationsEnd(widget.locator('html'), { except: PENDING_TIME_LEFT });
        expect(
          await backgroundsOf(widget, [
            '[data-pending-controls]',
            '[data-pending-controls] button:nth-of-type(1)',
            '[data-pending-controls] button:nth-of-type(2)',
          ]),
        ).toEqual([rowBackground, rowButtonBackground, rowButtonBackground]);
        for (const button of [send, cancel]) {
          const box = await cornersOf(button, false);
          expect({ width: box.width, height: box.height }).toEqual(rowButtonBox);
          expectInsideTheCircle(box.corners, centre);
        }
        await page.screenshot({
          path: join(SHOTS, `${engine}-circle-pending-${String(side)}-${theme}.png`),
        });
        await (theme === 'dark' ? cancel : send).click();
        await expect.poll(() => pendingRequestOf(page)).toBeNull();
        if (theme === 'light') await expect.poll(() => personSaid(page, sent)).toBe(true);

        const byKeyboard = `abre o painel ${theme}`;
        await postToService(page, '/assistant/simulate', {
          kind: 'pending_request',
          text: byKeyboard,
        });
        await expect(send).toBeVisible();
        const target = theme === 'dark' ? 'Mandar agora' : 'Cancelar o pedido';
        await tabTo(page, widget, target);
        await expect(widget.locator('[role="tooltip"]:not([data-state="closed"])')).toHaveText(
          PENDING_TOOLTIPS[target],
        );
        const focused = theme === 'dark' ? send : cancel;
        const ring = await cornersOf(focused, true);
        expect(ring.outline).toBe('solid');
        expectInsideTheCircle(ring.corners, centre);
        await waitUntilAnimationsEnd(widget.locator('html'), { except: PENDING_TIME_LEFT });
        await page.screenshot({
          path: join(SHOTS, `${engine}-circle-pending-${String(side)}-${theme}-focus.png`),
        });
        await page.keyboard.press(theme === 'dark' ? 'Enter' : 'Space');
        await expect.poll(() => pendingRequestOf(page)).toBeNull();
        if (theme === 'dark') await expect.poll(() => personSaid(page, byKeyboard)).toBe(true);
        await page.unrouteAll({ behavior: 'ignoreErrors' });
      }
    } finally {
      await postToService(page, '/assistant/conversation', { sessionId: null });
      await postToService(page, '/settings', { assistant: { projectRequestDelayMs: 3000 } });
    }
  });
}

test('attached to a project conversation, the folder name marks the bottom of the circle, clear of the controls and the line', async ({
  page,
}) => {
  await postToService(page, '/assistant/conversation', {
    project: { sessionId: 'scripted-vscode' },
  });
  try {
    const answer = await page.request.get(`${E2E_ORIGIN}/api/assistant`, {
      headers: { origin: E2E_ORIGIN },
    });
    const { folder } = (
      (await answer.json()) as { view: { status: { projectConversation: { folder: string } } } }
    ).view.status.projectConversation;
    const projectName =
      folder
        .split('/')
        .filter((part) => part !== '')
        .at(-1) ?? folder;
    const widget = await openCircle(page, 'dark', BACKDROPS.dark);
    const mark = widget.locator('[data-project-mark]');
    await expect(mark).toHaveText(projectName);
    await expect(mark).toBeVisible();
    await relayPointer(widget, 'h1');
    await expect.poll(opacityOf(widget)).toBe('1');
    await waitUntilAnimationsEnd(widget.locator('html'));
    const circle = widget.locator('[data-window-drag]');
    const [markBox = null, controls = null, faceLine = null] = await boxesIn(circle, [
      '[data-project-mark]',
      '[data-controls]',
      '[data-face-line]',
    ]);
    if (markBox === null || controls === null || faceLine === null) {
      throw new Error('a part of the circle is missing');
    }
    const centre = CIRCLE.width / 2;
    const radius = CIRCLE.width / 2;
    expect(markBox.top).toBeGreaterThanOrEqual(controls.bottom);
    const faceLineMiddle = (faceLine.top + faceLine.bottom) / 2;
    const faceFullyFadedBelow =
      faceLineMiddle + ((faceLine.bottom - faceLine.top) / 2) * FACE_FADE_CLEAR;
    expect(markBox.top).toBeGreaterThanOrEqual(faceFullyFadedBelow);
    expect(markBox.top).toBeGreaterThan(CIRCLE.height * 0.75);
    expect(Math.abs((markBox.left + markBox.right) / 2 - centre)).toBeLessThanOrEqual(1);
    for (const [x, y] of [
      [markBox.left, markBox.bottom],
      [markBox.right, markBox.bottom],
    ] as const) {
      expect(Math.hypot(x - centre, y - centre)).toBeLessThanOrEqual(radius);
    }
    const look = await mark.evaluate((element) => ({
      pointerEvents: getComputedStyle(element).pointerEvents,
      fontSize: getComputedStyle(element).fontSize,
      color: getComputedStyle(element).color,
    }));
    expect(look.pointerEvents).toBe('none');
    expect(Number.parseFloat(look.fontSize)).toBeLessThan(13);
    test.info().annotations.push({
      type: 'project mark',
      description: `mark ${JSON.stringify(markBox)}, controls ${JSON.stringify(controls)}, ${JSON.stringify(look)}`,
    });
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: join(SHOTS, 'circle-project-mark-pointer.png') });
    await relayPointer(widget, null);
    await expect.poll(opacityOf(widget)).toBe('0');
    await waitUntilAnimationsEnd(widget.locator('html'));
    await page.screenshot({ path: join(SHOTS, 'circle-project-mark-rest.png') });
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  } finally {
    await postToService(page, '/assistant/conversation', { sessionId: null });
  }
});

test('attached to a project conversation or not, the circle shows no mode button', async ({
  page,
}) => {
  await postToService(page, '/assistant/conversation', {
    project: { sessionId: 'scripted-vscode' },
  });
  try {
    const widget = await openCircle(page, 'dark', BACKDROPS.dark);
    await relayPointer(widget, 'h1');
    await expect.poll(opacityOf(widget)).toBe('1');
    const controls = widget.locator('[data-controls]');
    await expect(controls.getByRole('button', { name: 'Ligação' })).toBeVisible();
    await expect(widget.getByRole('button', { name: /modo/iu })).toHaveCount(0);
    await postToService(page, '/assistant/conversation', { sessionId: null });
    await expect(controls.getByRole('button', { name: 'Ligação' })).toBeVisible();
    await expect(widget.getByRole('button', { name: /modo/iu })).toHaveCount(0);
  } finally {
    await postToService(page, '/assistant/conversation', { sessionId: null });
  }
});
