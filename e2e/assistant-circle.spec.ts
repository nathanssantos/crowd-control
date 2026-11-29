import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_ASSISTANT_SETTINGS } from '@crowd-control/protocol';
import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { E2E_DIRECTORY, E2E_ORIGIN } from '../playwright.config.ts';
import { signIn } from './support.ts';

const NAME = 'Case';
const SHOTS = join(E2E_DIRECTORY, '..', 'shots', 'face');
const CIRCLE = { width: 168, height: 168 };
const SAFE_SIDE = CIRCLE.width / Math.SQRT2;
const SETTLE_MS = 400;
const SMALL_CONTROL_PX = 32;
const LINE_CLEARANCE_PX = 8;
const GLASS_ALPHA = 0.2;
const BACKDROPS = { dark: '#0b0d12', light: '#f4f1ea' } as const;

test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ page }) => {
  await signIn(page);
  const response = await page.request.post(`${E2E_ORIGIN}/api/settings`, {
    headers: { origin: E2E_ORIGIN },
    data: { assistant: { name: NAME, autonomy: 'manual', nameWatermark: true } },
  });
  expect(response.ok()).toBe(true);
  const asleep = await page.request.post(`${E2E_ORIGIN}/api/assistant/mute`, {
    headers: { origin: E2E_ORIGIN },
    data: { muted: true },
  });
  expect(asleep.ok()).toBe(true);
  const unmuted = await page.request.post(`${E2E_ORIGIN}/api/assistant/mute`, {
    headers: { origin: E2E_ORIGIN },
    data: { muted: false },
  });
  expect(unmuted.ok()).toBe(true);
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

test('a circle the size of the window, with the name, the line and the state inside the safe square', async ({
  page,
}) => {
  const widget = await openCircle(page, 'dark', BACKDROPS.dark);
  await expect(widget.locator('html')).toHaveAttribute('data-surface', 'widget-compact');
  const layout = await widget.locator('[data-window-drag]').evaluate((circle) => {
    const box = circle.getBoundingClientRect();
    const inside = (element: Element | null) => {
      if (element === null) return null;
      const rect = element.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    };
    return {
      box: { width: box.width, height: box.height },
      radius: getComputedStyle(circle).borderTopLeftRadius,
      name: inside(circle.querySelector('[data-status-place]')),
      state: inside(circle.querySelector('[data-status-place]')),
      controls: inside(circle.querySelector('[data-controls]')),
      background: getComputedStyle(circle).backgroundColor,
      body: getComputedStyle(circle.ownerDocument.body).backgroundColor,
    };
  });
  expect(layout.box).toEqual(CIRCLE);
  expect(layout.body).toBe('rgba(0, 0, 0, 0)');
  expect(layout.background).toMatch(/ 0\.2\)|, 0\.2\)/);
  const margin = (CIRCLE.width - SAFE_SIDE) / 2;
  for (const part of [layout.name, layout.state, layout.controls]) {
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
    await page.waitForTimeout(SETTLE_MS);
    const measured = await widget.locator('[data-window-drag]').evaluate((circle) => {
      const rectOf = (element: Element | null) => {
        if (element === null) return null;
        const rect = element.getBoundingClientRect();
        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
      };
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
        controls: rectOf(circle.querySelector('[data-controls]')),
        controlsTop: rectOf(circle.querySelector('[data-controls-top]')),
        buttons: Array.from(
          circle.querySelectorAll('[data-controls] button, [data-controls-top] button'),
          (button) => Math.round(button.getBoundingClientRect().height),
        ),
      };
    });
    expect(measured.circle).toBe(side);
    const margin = (side - side / Math.SQRT2) / 2;
    for (const part of [measured.watermark, measured.controls, measured.controlsTop]) {
      if (part === null) throw new Error('a part of the circle is missing');
      expect(part.left).toBeGreaterThanOrEqual(margin - 1);
      expect(part.right).toBeLessThanOrEqual(side - margin + 1);
      expect(part.top).toBeGreaterThanOrEqual(margin - 1);
      expect(part.bottom).toBeLessThanOrEqual(side - margin + 1);
    }
    expect(measured.lineHeight).toBeGreaterThan(side * 0.8);
    const band = measured.controlsTop;
    const bottomBand = measured.controls;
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
      await page.waitForTimeout(SETTLE_MS);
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
      const mark = await widget.locator('[data-watermark]').evaluate((element, behind) => {
        const range = element.ownerDocument.createRange();
        range.selectNodeContents(element);
        const text = range.getBoundingClientRect();
        const lines = new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.top)))
          .size;
        const parse = (color: string): number[] => {
          const probe = document.createElement('canvas').getContext('2d');
          if (probe === null) return [0, 0, 0, 1];
          probe.clearRect(0, 0, 1, 1);
          probe.fillStyle = color;
          probe.fillRect(0, 0, 1, 1);
          const [r = 0, g = 0, b = 0, a = 255] = probe.getImageData(0, 0, 1, 1).data;
          return [r, g, b, a / 255];
        };
        const circle = element.closest('[data-window-drag]');
        const [tr = 0, tg = 0, tb = 0, ta = 1] = parse(
          circle === null ? 'transparent' : getComputedStyle(circle).backgroundColor,
        );
        const [br = 0, bg = 0, bb = 0] = parse(behind);
        const ground = [tr * ta + br * (1 - ta), tg * ta + bg * (1 - ta), tb * ta + bb * (1 - ta)];
        const [fr = 0, fg = 0, fb = 0, fa = 1] = parse(getComputedStyle(element).color);
        const [gr = 0, gg = 0, gb = 0] = ground;
        const ink = [fr * fa + gr * (1 - fa), fg * fa + gg * (1 - fa), fb * fa + gb * (1 - fa)];
        const weights = [0.2126, 0.7152, 0.0722];
        const luminance = (rgb: number[]) =>
          rgb.slice(0, 3).reduce((sum, value, index) => {
            const c = value / 255;
            const linear = c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
            return sum + linear * (weights[index] ?? 0);
          }, 0);
        const fore = luminance(ink);
        const back = luminance(ground);
        return {
          left: text.left,
          right: text.right,
          lines,
          uppercase: getComputedStyle(element).textTransform,
          ratio: (Math.max(fore, back) + 0.05) / (Math.min(fore, back) + 0.05),
          belowTheLine:
            Number(getComputedStyle(element).zIndex || 0) <=
            Number(
              getComputedStyle(element.parentElement?.querySelector('canvas') ?? element).zIndex ||
                0,
            ),
        };
      }, backdrop);
      const margin = (CIRCLE.width - SAFE_SIDE) / 2;
      expect(mark.lines).toBe(1);
      expect(mark.left).toBeGreaterThanOrEqual(margin - 1);
      expect(mark.right).toBeLessThanOrEqual(CIRCLE.width - margin + 1);
      expect(mark.uppercase).toBe('uppercase');
      expect(mark.ratio, `${name}, ${theme} over ${backdrop}`).toBeLessThan(2.5);
      test.info().annotations.push({
        type: 'contraste da marca',
        description: `${test.info().project.name} ${name} ${theme} sobre ${backdrop}: ${mark.ratio.toFixed(2)}`,
      });
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
  });
}

async function post(page: Page, path: string, data: unknown): Promise<unknown> {
  const response = await page.request.post(`${E2E_ORIGIN}/api${path}`, {
    headers: { origin: E2E_ORIGIN },
    data,
  });
  expect(response.ok(), `${path}: ${String(response.status())}`).toBe(true);
  return response.status() === 204 ? null : ((await response.json()) as unknown);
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

test('the mask follows what the canvas draws: wide for the closed eye, narrow for the open line', async ({
  page,
}) => {
  const widget = await openCircle(page, 'dark', BACKDROPS.dark);
  await expect
    .poll(async () => {
      const now = await maskOf(widget);
      return now.settled && now.sign === 'drawing' && WIDE.test(now.mask) ? now.rest : '';
    })
    .toBe('figure:asleep');
  await post(page, '/assistant/talk', { action: 'tap' });
  await post(page, '/assistant/simulate', {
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
  await post(page, '/assistant/talk', { action: 'tap' });
  await post(page, '/assistant/simulate', {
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
  await post(page, '/assistant/talk', { action: 'tap' });
  await post(page, '/assistant/simulate', {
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
  await relayPointer(widget, '[data-controls] button[aria-label="Mudo"] svg');
  await expect(widget.getByRole('tooltip')).toContainText('Ouvindo');
  const hovered = await widget
    .getByRole('button', { name: 'Mudo' })
    .evaluate((button) => getComputedStyle(button).backgroundColor);
  expect(hovered).not.toBe('rgba(0, 0, 0, 0)');
  await relayPointer(widget, null);
  await expect.poll(opacity).toBe('0');
  await page.keyboard.press(test.info().project.name === 'webkit' ? 'Alt+Tab' : 'Tab');
  await expect.poll(opacity).toBe('1');
});

test('the mode shows only with the other controls, and the button that comes back shows the mode chosen', async ({
  page,
}) => {
  const widget = await openCircle(page, 'dark', BACKDROPS.dark);
  const opacity = opacityOf(widget);
  await expect.poll(opacity).toBe('0');
  await expect(widget.locator('[data-mode-mark]')).toHaveCount(0);
  await relayPointer(widget, 'h1');
  await expect.poll(opacity).toBe('1');
  await widget.getByRole('button', { name: 'Modo manual' }).click();
  await relayPointer(widget, null);
  await expect.poll(opacity).toBe('0');
  await relayPointer(widget, 'h1');
  await expect.poll(opacity).toBe('1');
  await expect(widget.getByRole('button', { name: 'Modo automático' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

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
      await page.waitForTimeout(SETTLE_MS);
      const read = await widget.locator('[data-window-drag]').evaluate((circle, behind) => {
        const parse = (color: string): number[] => {
          const probe = document.createElement('canvas').getContext('2d');
          if (probe === null) return [0, 0, 0, 1];
          probe.clearRect(0, 0, 1, 1);
          probe.fillStyle = color;
          probe.fillRect(0, 0, 1, 1);
          const [r = 0, g = 0, b = 0, a = 255] = probe.getImageData(0, 0, 1, 1).data;
          return [r, g, b, a / 255];
        };
        const layersAbove = (element: Element): Element[] => {
          const chain: Element[] = [];
          for (let at: Element | null = element; at !== null; at = at.parentElement)
            chain.unshift(at);
          return chain;
        };
        const groundOf = (element: Element): number[] =>
          layersAbove(element).reduce((ground, layer) => {
            const [r = 0, g = 0, b = 0, a = 0] = parse(getComputedStyle(layer).backgroundColor);
            const [gr = 0, gg = 0, gb = 0] = ground;
            return [r * a + gr * (1 - a), g * a + gg * (1 - a), b * a + gb * (1 - a)];
          }, parse(behind));
        const weights = [0.2126, 0.7152, 0.0722];
        const luminance = (rgb: number[]) =>
          rgb.slice(0, 3).reduce((sum, value, index) => {
            const c = value / 255;
            const linear = c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
            return sum + linear * (weights[index] ?? 0);
          }, 0);
        const contrast = (color: string, ground: number[]) => {
          const [r = 0, g = 0, b = 0, a = 1] = parse(color);
          const [gr = 0, gg = 0, gb = 0] = ground;
          const fore = luminance([
            r * a + gr * (1 - a),
            g * a + gg * (1 - a),
            b * a + gb * (1 - a),
          ]);
          const back = luminance(ground);
          return (Math.max(fore, back) + 0.05) / (Math.min(fore, back) + 0.05);
        };
        const haloOf = (element: Element) => {
          const halo = document.createElement('span');
          halo.style.color = 'var(--color-canvas)';
          element.append(halo);
          const color = parse(getComputedStyle(halo).color);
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
        const line = contrast(getComputedStyle(accent).color, groundOf(canvas));
        accent.remove();
        const restingLayers = layersAbove(canvas).filter(
          (layer) =>
            !layer.matches(
              '[data-controls], [data-controls] *, [data-controls-top], [data-controls-top] *',
            ),
        );
        return {
          heaviest: Math.max(
            ...restingLayers.map((layer) => parse(getComputedStyle(layer).backgroundColor)[3] ?? 0),
          ),
          line,
          watermark: contrast(getComputedStyle(watermark).color, groundOf(watermark)),
          icon: contrast(getComputedStyle(icon).color, haloOf(icon)),
          halo: getComputedStyle(icon.querySelector('svg') ?? icon).filter,
        };
      }, backdrop);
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
      await page.waitForTimeout(SETTLE_MS);
      await page.screenshot({ path: join(SHOTS, `${name}-rest.png`) });
      await page.request.post(`${E2E_ORIGIN}/api/settings`, {
        headers: { origin: E2E_ORIGIN },
        data: { assistant: { nameWatermark: false } },
      });
      await expect(widget.locator('[data-watermark]')).toHaveCount(0);
      await page.waitForTimeout(SETTLE_MS);
      await page.screenshot({ path: join(SHOTS, `${name}-rest-without-the-name.png`) });
      await page.request.post(`${E2E_ORIGIN}/api/settings`, {
        headers: { origin: E2E_ORIGIN },
        data: { assistant: { nameWatermark: true } },
      });
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
  }
});
