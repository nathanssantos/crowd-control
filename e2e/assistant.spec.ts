import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { AssistantSnapshot, AssistantState, SimulateBody } from '@crowd-control/protocol';
import { expect, type Page, test } from '@playwright/test';
import { E2E_DIRECTORY, E2E_ORIGIN } from '../playwright.config.ts';
import { signIn } from './support.ts';

const NAME = 'Case';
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
  unavailable: 'Indisponível',
};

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
    assistant: { name: NAME, wakeByVoice: false, speech: 'voice' },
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
  await expect(stateLine(page)).toContainText('Pronto', { timeout: 15_000 });
  const caption = page.getByRole('region', { name: 'Legenda' });
  await expect(caption).toContainText('qual o seu humor');
  await expect(caption).toContainText('Humor em 75 por cento.');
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
  await expect(stateLine(page)).toContainText('Pronto');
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
  await expect(stateLine(page)).toContainText('Pronto');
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
  await expect(stateLine(page)).toContainText('Pronto');
  await expect(page.getByRole('button', { name: 'Falar' })).toBeEnabled();
});

test('with the call by voice off a wake does nothing; turned on in the face, a wake listens', async ({
  page,
}) => {
  await openFace(page);
  expect(await simulate(page, { kind: 'wake' })).toBe(false);
  await expect(stateLine(page)).toContainText('Pronto');
  await page.getByRole('switch', { name: 'Chamada por voz' }).click();
  await expect(page.getByRole('switch', { name: 'Chamada por voz' })).toBeChecked();
  await expect.poll(async () => (await assistantOf(page)).view.status.microphoneOpen).toBe(true);
  expect(await simulate(page, { kind: 'wake' })).toBe(true);
  await expect(stateLine(page)).toContainText('Ouvindo');
});

test('the silent mode answers on the screen only', async ({ page }) => {
  await openFace(page);
  await page.getByRole('switch', { name: 'Modo silencioso' }).click();
  await expect(page.getByRole('switch', { name: 'Modo silencioso' })).toBeChecked();
  await ask(page, 'oi de novo');
  await expect(page.getByRole('region', { name: 'Legenda' })).toContainText('Ouvi: oi de novo.');
  await expect
    .poll(async () => (await assistantOf(page)).view.captions.at(-1))
    .toMatchObject({ role: 'assistant', voiced: 0, outcome: 'done' });
  await expect(stateLine(page)).toContainText('Pronto');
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
        await expect(page.locator('canvas')).toHaveAttribute('data-look', state);
        await page.screenshot({ path: join(SHOTS, `${theme}-${size}-${state}.png`) });
      }
    }
  }
});
