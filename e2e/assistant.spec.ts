import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { AssistantSnapshot, AssistantState, SimulateBody } from '@crowd-control/protocol';
import { expect, type Page, test } from '@playwright/test';
import { E2E_DIRECTORY, E2E_ORIGIN } from '../playwright.config.ts';
import { signIn } from './support.ts';

const NAME = 'Case';
const AT_REST = /Pronto|Em conversa, pode falar/;
const SHOTS = join(E2E_DIRECTORY, '..', 'shots', 'face');
const SIDEBAR = { width: 300, height: 560 };
const FLOATING = { width: 420, height: 320 };
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const STATE_WORDS: Record<AssistantState, string> = {
  idle: 'Pronto',
  listening: 'Ouvindo',
  thinking: 'Pensando',
  speaking: 'Falando',
  waiting: 'Esperando você',
  muted: 'No mudo',
  handed_over: 'No Claude Code',
  unavailable: 'Indisponível',
};
const WIDGET_COMPACT = { width: 168, height: 168 };
const SETTLE_MS = 400;
const WIDGET_FULL = { width: 1280, height: 800 };
const TAB_FOR_THE_WIDGET = { width: 384, height: 600 };
const BACKDROPS = { dark: '#0b0d12', light: '#f4f1ea' } as const;

test.describe.configure({ mode: 'serial' });

async function call(page: Page, method: 'GET' | 'POST', path: string, data?: unknown) {
  const response = await page.request.fetch(`${E2E_ORIGIN}/api${path}`, {
    method,
    headers: { origin: E2E_ORIGIN },
    ...(data === undefined ? {} : { data }),
  });
  expect(
    response.ok(),
    `${method} ${path}: ${String(response.status())} ${await response.text()}`,
  ).toBe(true);
  return response.status() === 204 ? null : ((await response.json()) as unknown);
}

async function assistantOf(page: Page): Promise<AssistantSnapshot> {
  return (await call(page, 'GET', '/assistant')) as AssistantSnapshot;
}

async function simulate(page: Page, body: SimulateBody): Promise<boolean> {
  return ((await call(page, 'POST', '/assistant/simulate', body)) as { heard: boolean }).heard;
}

async function reach(page: Page, state: AssistantState): Promise<void> {
  await expect.poll(async () => (await assistantOf(page)).view.status.state).toBe(state);
}

async function calm(page: Page): Promise<void> {
  await simulate(page, { kind: 'hand_over', terminalId: null });
  await call(page, 'POST', '/assistant/mute', { muted: true });
  await call(page, 'POST', '/assistant/mute', { muted: false });
  await reach(page, 'idle');
}

function stateLine(page: Page) {
  return page.getByRole('status');
}

async function openFace(page: Page, theme: 'dark' | 'light' = 'dark'): Promise<void> {
  await page.goto(`/assistant?theme=${theme}`);
  await expect(page.getByRole('heading', { level: 1, name: NAME })).toBeVisible();
}

async function ask(page: Page, text: string): Promise<void> {
  await call(page, 'POST', '/assistant/talk', { action: 'tap' });
  await simulate(page, { kind: 'say', text, durationMs: 150 });
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await call(page, 'POST', '/settings', {
    assistant: { name: NAME, wakeByVoice: false, voiceOn: true, speechVolume: 0.8 },
  });
  await calm(page);
});

test('the face carries the name, draws the line in WebGL out of reading, and says the state', async ({
  page,
}) => {
  await openFace(page);
  await expect(page).toHaveTitle(`${NAME} · Crowd Control`);
  const line = page.locator('canvas');
  await expect(line).toHaveAttribute('data-renderer', 'webgl');
  await expect(line).toHaveAttribute('aria-hidden', 'true');
  await expect(stateLine(page)).toHaveText(`${NAME}: Pronto`);
});

test('a tap, a phrase and the answer: the states change and the caption shows both', async ({
  page,
}) => {
  await openFace(page);
  await page.getByRole('button', { name: 'Falar' }).focus();
  await page.keyboard.press('Enter');
  await expect(stateLine(page)).toContainText('Ouvindo');
  await expect(page.getByRole('button', { name: 'Falar' })).toHaveAttribute('aria-pressed', 'true');
  await simulate(page, { kind: 'say', text: 'qual o seu humor', durationMs: 150 });
  await expect(stateLine(page)).toContainText('Falando');
  await expect(stateLine(page)).toContainText(AT_REST, { timeout: 15_000 });
  const caption = page.getByRole('region', { name: 'Legenda' });
  await expect(caption).toContainText('qual o seu humor');
  await expect(caption).toContainText('Humor em 75 por cento.');
});

test('in an open conversation the face follows one spoken turn: rest, listening, thinking, speaking', async ({
  page,
}) => {
  await openFace(page);
  await ask(page, 'qual o seu humor');
  await expect(stateLine(page)).toContainText(AT_REST, { timeout: 15_000 });
  await page.evaluate(() => {
    const line = document.querySelector('[role="status"]');
    const seen: string[] = [];
    Object.assign(window, { seenStates: seen });
    if (line === null) return;
    seen.push(line.textContent);
    new MutationObserver(() => {
      const text = line.textContent;
      if (seen.at(-1) !== text) seen.push(text);
    }).observe(line, { subtree: true, childList: true, characterData: true });
  });
  await simulate(page, { kind: 'say', text: 'conta uma história', durationMs: 900 });
  await expect(stateLine(page)).toContainText('Falando', { timeout: 15_000 });
  const seen = await page.evaluate(
    () => (window as unknown as { seenStates: string[] }).seenStates,
  );
  const order = ['Em conversa', 'Ouvindo', 'Pensando', 'Falando'].map((word) =>
    seen.findIndex((text) => text.includes(word)),
  );
  expect(order.every((index) => index >= 0)).toBe(true);
  expect([...order].sort((a, b) => a - b)).toEqual(order);
});

test('holding the button listens while it is held', async ({ page }) => {
  await openFace(page);
  const talk = page.getByRole('button', { name: 'Falar' });
  await talk.hover();
  await page.mouse.down();
  await expect(stateLine(page)).toContainText('Ouvindo');
  expect((await assistantOf(page)).view.status.talk).toBe('hold');
  await simulate(page, { kind: 'say', text: 'oi', durationMs: 600 });
  await page.waitForTimeout(400);
  await page.mouse.up();
  await expect(page.getByRole('region', { name: 'Legenda' })).toContainText('Ouvi: oi.');
});

test('"para" over the voice stops it, and the rest of the answer stays in the caption', async ({
  page,
}) => {
  await openFace(page);
  await ask(page, 'conta uma história');
  await expect(stateLine(page)).toContainText('Falando');
  await expect(page.getByRole('button', { name: 'Calar' })).toBeEnabled();
  await simulate(page, { kind: 'say', text: 'para', durationMs: 150 });
  await expect(stateLine(page)).toContainText(AT_REST);
  const caption = page.getByRole('region', { name: 'Legenda' });
  await expect(caption).toContainText('Parou de falar aqui. O resto ficou só na tela.');
  await expect(caption).toContainText('O resto da história ficava escrito na tela', {
    timeout: 10_000,
  });
});

test('the stop button silences the voice', async ({ page }) => {
  await openFace(page);
  await ask(page, 'conta uma história');
  await expect(stateLine(page)).toContainText('Falando');
  await page.getByRole('button', { name: 'Calar' }).click();
  await expect(stateLine(page)).toContainText(AT_REST);
});

test('mute blocks the talk button until it is lifted', async ({ page }) => {
  await openFace(page);
  const mute = page.getByRole('button', { name: 'Mudo' });
  await mute.click();
  await expect(stateLine(page)).toContainText('No mudo');
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Falar' })).toBeDisabled();
  await expect(page.getByText('No mudo. Tire do mudo para falar.')).toBeVisible();
  expect((await assistantOf(page)).view.status.microphoneOpen).toBe(false);
  await mute.click();
  await expect(stateLine(page)).toContainText(AT_REST);
  await expect(page.getByRole('button', { name: 'Falar' })).toBeEnabled();
});

test('with the call by voice off a wake does nothing; turned on in the face, a wake listens', async ({
  page,
}) => {
  await openFace(page);
  expect(await simulate(page, { kind: 'wake' })).toBe(false);
  await expect(stateLine(page)).toContainText(AT_REST);
  await page.getByRole('button', { name: 'Chamada por voz' }).click();
  await expect(page.getByRole('button', { name: 'Chamada por voz' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect.poll(async () => (await assistantOf(page)).view.status.microphoneOpen).toBe(true);
  expect(await simulate(page, { kind: 'wake' })).toBe(true);
  await expect(stateLine(page)).toContainText('Ouvindo');
});

test('the speaker button opens the volume in percent, moved by keyboard, and the voice switch next to it', async ({
  page,
}) => {
  await openFace(page);
  const button = page.getByRole('button', { name: 'Volume e voz' });
  await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  const slider = page.getByRole('slider', { name: 'Volume da voz' });
  await expect(slider).toHaveAttribute('aria-valuetext', '80%');
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await assistantOf(page)).settings.speechVolume).toBe(0.81);
  await expect(slider).toHaveAttribute('aria-valuetext', '81%');
});

test('with the voice off, nothing is spoken and the answer comes only as text', async ({
  page,
}) => {
  await openFace(page);
  await page.getByRole('button', { name: 'Volume e voz' }).click();
  await page.getByRole('button', { name: 'Voz', exact: true }).click();
  await expect(page.getByText('Sem voz: a resposta vem só em texto.')).toBeVisible();
  await ask(page, 'oi de novo');
  await expect(page.getByRole('region', { name: 'Legenda' })).toContainText('Ouvi: oi de novo.');
  await expect
    .poll(async () => (await assistantOf(page)).view.captions.at(-1))
    .toMatchObject({ role: 'assistant', voiced: 0, outcome: 'done' });
  await expect(stateLine(page)).toContainText(AT_REST);
});

test('items that wait show their class and change, are marked as shown, and a click answers each', async ({
  page,
}) => {
  await openFace(page);
  await simulate(page, {
    kind: 'propose',
    summary: 'Mudar o modelo para o Opus',
    gateClass: 'authorize',
    setting: { key: 'model', before: 'sonnet', after: 'opus' },
  });
  await simulate(page, {
    kind: 'propose',
    summary: 'Publicar em produção',
    gateClass: 'screen_only',
  });
  const waiting = page.getByRole('region', { name: 'Esperando a sua autorização' });
  await expect(waiting.getByRole('listitem', { name: 'Mudar o modelo para o Opus' })).toContainText(
    'De sonnet para opus',
  );
  await expect(waiting.getByRole('listitem', { name: 'Publicar em produção' })).toContainText(
    'Só na tela',
  );
  await expect
    .poll(async () => (await assistantOf(page)).view.items.map((item) => item.state))
    .toEqual(['shown', 'shown']);
  await waiting.getByRole('button', { name: 'Negar: Publicar em produção' }).click();
  await waiting.getByRole('button', { name: 'Aprovar: Mudar o modelo para o Opus' }).click();
  await expect(waiting).toBeHidden();
  expect((await assistantOf(page)).view.items).toEqual([]);
});

test('handed over to Claude Code, the face says so and blocks talking until it comes back', async ({
  page,
}) => {
  await openFace(page);
  await simulate(page, { kind: 'hand_over', terminalId: 'terminal-x' });
  await expect(stateLine(page)).toContainText('No Claude Code');
  await expect(
    page.getByText('Aberto no Claude Code. A conversa continua no terminal.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Falar' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Abrir no Claude Code' })).toBeDisabled();
  await simulate(page, { kind: 'hand_over', terminalId: null });
  await expect(stateLine(page)).toContainText(AT_REST);
});

test('in a browser, the button shows the command that opens the conversation in Claude Code', async ({
  page,
}) => {
  await page.route(`${E2E_ORIGIN}/api/assistant/open-in-claude-code`, (route) =>
    route.fulfill({ json: { terminalId: 'terminal-y', sessionId: 'conversa-1' } }),
  );
  await page.route(`${E2E_ORIGIN}/api/terminals/terminal-y`, (route) =>
    route.fulfill({
      json: {
        terminalId: 'terminal-y',
        command: 'claude --resume conversa-1',
        directory: '/dev/assistant',
      },
    }),
  );
  await openFace(page);
  await page.getByRole('button', { name: 'Abrir no Claude Code' }).click();
  await expect(page.getByText('claude --resume conversa-1')).toBeVisible();
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

async function openWidget(page: Page, theme: 'dark' | 'light', backdrop: string): Promise<void> {
  await page.route(`${E2E_ORIGIN}/widget-backdrop`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html style="color-scheme:${theme}"><body style="margin:0;background:${backdrop}">
<iframe title="widget" src="/assistant?surface=widget&theme=${theme}" style="width:100vw;height:100vh;border:0;background:transparent" allowtransparency="true"></iframe>
</body></html>`,
    }),
  );
  await page.goto('/widget-backdrop');
  await expect(
    page.frameLocator('iframe[title="widget"]').getByRole('heading', { level: 1, name: NAME }),
  ).toBeVisible();
}

test('the native window: a glass circle when small, with controls only under the pointer; the whole face when large', async ({
  page,
}) => {
  await page.setViewportSize(WIDGET_COMPACT);
  await openWidget(page, 'dark', BACKDROPS.dark);
  const widget = page.frameLocator('iframe[title="widget"]');
  await expect(widget.locator('html')).toHaveAttribute('data-surface', 'widget-compact');
  const circle = widget.locator('[data-window-region="drag"]');
  const shape = await circle.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const name = element.querySelector('h1')?.getBoundingClientRect();
    return {
      width: box.width,
      height: box.height,
      radius: getComputedStyle(element).borderTopLeftRadius,
      background: getComputedStyle(element).backgroundColor,
      nameCenter: name === undefined ? -1 : name.left + name.width / 2,
      center: box.left + box.width / 2,
    };
  });
  expect(shape.width).toBe(WIDGET_COMPACT.width);
  expect(shape.height).toBe(WIDGET_COMPACT.height);
  expect(Math.abs(shape.nameCenter - shape.center)).toBeLessThanOrEqual(1);
  expect(shape.background).toMatch(/\/ 0\.7\)|, 0\.7\)/);
  expect(
    await widget.locator('body').evaluate((body) => getComputedStyle(body).backgroundColor),
  ).toBe('rgba(0, 0, 0, 0)');
  const controls = widget.locator('[data-window-region="control"]').first();
  const opacity = () => controls.evaluate((element) => getComputedStyle(element).opacity);
  await expect.poll(opacity).toBe('0');
  await expect(widget.locator('[data-mode-mark="manual"]')).toBeVisible();
  await circle.hover();
  await expect.poll(opacity).toBe('1');
  await expect(widget.getByRole('button', { name: 'Falar' })).toBeVisible();
  await expect(widget.getByRole('button', { name: 'Mudo' })).toBeVisible();
  await expect(widget.getByRole('button', { name: 'Modo manual' })).toBeVisible();
  await page.mouse.move(0, 0);
  await expect.poll(opacity).toBe('0');
  await page.keyboard.press('Tab');
  await expect.poll(opacity).toBe('1');
  await expect(widget.getByRole('region', { name: 'Legenda' })).toHaveCount(0);
  await page.setViewportSize(WIDGET_FULL);
  await expect(widget.locator('html')).toHaveAttribute('data-surface', 'widget-full');
  await expect(widget.getByRole('button', { name: 'Volume e voz' })).toBeVisible();
  expect(
    await widget.locator('body').evaluate((body) => getComputedStyle(body).backgroundColor),
  ).toBe('rgba(0, 0, 0, 0)');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('the text and the icons of the circle read over a light and a dark backdrop, in both themes', async ({
  page,
}) => {
  await page.setViewportSize(WIDGET_COMPACT);
  for (const theme of ['dark', 'light'] as const) {
    for (const backdrop of Object.values(BACKDROPS)) {
      await openWidget(page, theme, backdrop);
      const widget = page.frameLocator('iframe[title="widget"]');
      await widget.locator('[data-window-region="drag"]').hover();
      await page.waitForTimeout(SETTLE_MS);
      const ratios = await widget
        .locator('[data-window-region="drag"]')
        .evaluate((circle, behind) => {
          const parse = (color: string): number[] => {
            const probe = document.createElement('canvas').getContext('2d');
            if (probe === null) return [0, 0, 0, 1];
            probe.clearRect(0, 0, 1, 1);
            probe.fillStyle = color;
            probe.fillRect(0, 0, 1, 1);
            const [r = 0, g = 0, b = 0, a = 255] = probe.getImageData(0, 0, 1, 1).data;
            return [r, g, b, a / 255];
          };
          const [tr = 0, tg = 0, tb = 0, ta = 1] = parse(getComputedStyle(circle).backgroundColor);
          const [br = 0, bg = 0, bb = 0] = parse(behind);
          const ground = [
            tr * ta + br * (1 - ta),
            tg * ta + bg * (1 - ta),
            tb * ta + bb * (1 - ta),
          ];
          const weights = [0.2126, 0.7152, 0.0722];
          const luminance = (rgb: number[]) =>
            rgb.slice(0, 3).reduce((sum, value, index) => {
              const c = value / 255;
              const linear = c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
              return sum + linear * (weights[index] ?? 0);
            }, 0);
          const ratio = (element: Element) => {
            const fore = luminance(parse(getComputedStyle(element).color));
            const back = luminance(ground);
            return (Math.max(fore, back) + 0.05) / (Math.min(fore, back) + 0.05);
          };
          const name = circle.querySelector('h1');
          const state = circle.querySelector('[role="status"]');
          const icon = circle.querySelector('button');
          return {
            name: name === null ? 0 : ratio(name),
            state: state === null ? 0 : ratio(state),
            icon: icon === null ? 0 : ratio(icon),
          };
        }, backdrop);
      expect(ratios.name, `${theme} over ${backdrop}`).toBeGreaterThanOrEqual(4.5);
      expect(ratios.state, `${theme} over ${backdrop}`).toBeGreaterThanOrEqual(4.5);
      expect(ratios.icon, `${theme} over ${backdrop}`).toBeGreaterThanOrEqual(3);
      await page.screenshot({
        path: join(SHOTS, `${theme}-circle-hover-on-${backdrop.slice(1)}.png`),
      });
      await page.mouse.move(0, 0);
      await page.waitForTimeout(SETTLE_MS);
      await page.screenshot({
        path: join(SHOTS, `${theme}-circle-rest-on-${backdrop.slice(1)}.png`),
      });
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
  }
});

test('the light theme comes from the address, and less motion calms the line', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openFace(page, 'light');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('canvas')).toHaveAttribute('data-reduced-motion', 'true');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(page.locator('canvas')).toHaveAttribute('data-reduced-motion', 'false');
});

for (const theme of ['dark', 'light'] as const) {
  test(`the face passes the scan in the ${theme} theme, at the width of the sidebar`, async ({
    page,
  }) => {
    await page.setViewportSize(SIDEBAR);
    await openFace(page, theme);
    await ask(page, 'conta uma história');
    await expect(stateLine(page)).toContainText('Falando');
    const result = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(result.violations.map((violation) => violation.id)).toEqual([]);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

const POSES: Record<Exclude<AssistantState, 'unavailable'>, (page: Page) => Promise<void>> = {
  handed_over: async (page) => {
    await simulate(page, { kind: 'hand_over', terminalId: 'terminal-x' });
    await page.waitForTimeout(600);
  },
  idle: (page) => page.waitForTimeout(400),
  listening: async (page) => {
    await call(page, 'POST', '/assistant/talk', { action: 'tap' });
    await simulate(page, { kind: 'say', text: 'oi', durationMs: 6000 });
    await page.waitForTimeout(1200);
  },
  thinking: async (page) => {
    await ask(page, 'pensa devagar');
    await reach(page, 'thinking');
    await page.waitForTimeout(800);
  },
  speaking: async (page) => {
    await ask(page, 'conta uma história');
    await reach(page, 'speaking');
    await page.waitForTimeout(1500);
  },
  waiting: async (page) => {
    await ask(page, 'me faz uma pergunta');
    await reach(page, 'waiting');
    await page.waitForTimeout(600);
  },
  muted: async (page) => {
    await call(page, 'POST', '/assistant/mute', { muted: true });
    await page.waitForTimeout(600);
  },
};

test('every state is captured in both themes, in the sidebar and in the floating window', async ({
  page,
}) => {
  test.setTimeout(1000 * 150);
  mkdirSync(SHOTS, { recursive: true });
  for (const theme of ['dark', 'light'] as const) {
    for (const [size, viewport] of [
      ['sidebar', SIDEBAR],
      ['floating', FLOATING],
    ] as const) {
      await page.setViewportSize(viewport);
      await openFace(page, theme);
      for (const [state, pose] of Object.entries(POSES)) {
        await calm(page);
        await pose(page);
        await expect(stateLine(page)).toContainText(STATE_WORDS[state as AssistantState]);
        await expect(page.locator('canvas')).toHaveAttribute(
          'data-look',
          state === 'handed_over' ? 'muted' : state,
        );
        await page.screenshot({ path: join(SHOTS, `${theme}-${size}-${state}.png`) });
      }
    }
  }
});

test('the new parts are captured in both themes: the volume open, the voice off, items waiting, handed over', async ({
  page,
}) => {
  test.setTimeout(1000 * 120);
  mkdirSync(SHOTS, { recursive: true });
  for (const theme of ['dark', 'light'] as const) {
    await page.setViewportSize(SIDEBAR);
    await calm(page);
    await call(page, 'POST', '/settings', { assistant: { voiceOn: true, speechVolume: 0.8 } });
    await openFace(page, theme);
    await page.getByRole('button', { name: 'Volume e voz' }).click();
    await page.screenshot({ path: join(SHOTS, `${theme}-sidebar-volume-open.png`) });
    const voice = page.getByRole('button', { name: 'Voz', exact: true });
    await voice.click();
    await expect(page.getByText('Sem voz: a resposta vem só em texto.')).toBeVisible();
    await expect(voice).toHaveAttribute('aria-pressed', 'false');
    await expect(voice).toBeEnabled();
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(SHOTS, `${theme}-sidebar-voice-off.png`) });
    await call(page, 'POST', '/settings', { assistant: { voiceOn: true } });
    await simulate(page, {
      kind: 'propose',
      summary: 'Mudar o modelo para o Opus',
      gateClass: 'authorize',
      setting: { key: 'model', before: 'sonnet', after: 'opus' },
    });
    await simulate(page, {
      kind: 'propose',
      summary: 'Publicar em produção',
      gateClass: 'screen_only',
    });
    await expect(page.getByRole('region', { name: 'Esperando a sua autorização' })).toBeVisible();
    await page
      .getByRole('region', { name: 'Esperando a sua autorização' })
      .scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(SHOTS, `${theme}-sidebar-items.png`) });
    for (const item of (await assistantOf(page)).view.items) {
      await call(page, 'POST', `/assistant/items/${item.id}/answer`, { decision: 'deny' });
    }
    await simulate(page, { kind: 'hand_over', terminalId: 'terminal-x' });
    await expect(stateLine(page)).toContainText('No Claude Code');
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      document.querySelector('main div')?.scrollTo(0, 0);
    });
    await page.screenshot({ path: join(SHOTS, `${theme}-sidebar-handed-over.png`) });
    await simulate(page, { kind: 'hand_over', terminalId: null });
  }
  for (const theme of ['dark', 'light'] as const) {
    for (const [name, backdrop] of Object.entries(BACKDROPS)) {
      await page.setViewportSize(WIDGET_COMPACT);
      await calm(page);
      await openWidget(page, theme, backdrop);
      await ask(page, 'conta uma história');
      await reach(page, 'speaking');
      await page.waitForTimeout(1200);
      await page.screenshot({ path: join(SHOTS, `${theme}-widget-compact-on-${name}.png`) });
      await page.setViewportSize(WIDGET_FULL);
      await page.waitForTimeout(800);
      await page.screenshot({ path: join(SHOTS, `${theme}-widget-full-on-${name}.png`) });
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
  }
});

test('the widget draws the same line as the tab, in every state, side by side', async ({
  page,
}) => {
  test.setTimeout(1000 * 150);
  mkdirSync(SHOTS, { recursive: true });
  const sizeOf = (canvas: ReturnType<Page['locator']>) =>
    canvas.evaluate((element) => ({
      width: element.clientWidth,
      height: element.clientHeight,
      renderer: (element as HTMLCanvasElement).dataset.renderer,
      look: (element as HTMLCanvasElement).dataset.look,
    }));
  for (const [state, pose] of Object.entries(POSES)) {
    await page.setViewportSize(TAB_FOR_THE_WIDGET);
    await calm(page);
    await openFace(page, 'dark');
    await pose(page);
    const tab = page.locator('canvas');
    const inTab = await sizeOf(tab);
    await tab.screenshot({ path: join(SHOTS, `line-${state}-tab.png`) });
    await page.setViewportSize(WIDGET_COMPACT);
    await calm(page);
    await openWidget(page, 'dark', BACKDROPS.light);
    await pose(page);
    const widget = page.frameLocator('iframe[title="widget"]').locator('canvas');
    const inWidget = await sizeOf(widget);
    await widget.screenshot({ path: join(SHOTS, `line-${state}-widget.png`) });
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    expect({ ...inWidget, width: 0 }).toEqual({ ...inTab, width: 0 });
    expect(inTab.renderer).toBe('webgl');
  }
});
