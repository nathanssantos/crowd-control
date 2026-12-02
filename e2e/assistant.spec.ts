import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { AssistantSnapshot, AssistantState, SimulateBody } from '@crowd-control/protocol';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { E2E_DIRECTORY, E2E_ORIGIN } from '../playwright.config.ts';
import { signIn, waitUntilAnimationsEnd } from './support.ts';

const NAME = 'Case';
const AT_REST = /Pronto|Em conversa, pode falar/;
const CALL_OPEN = 'Em conversa, pode falar';
const WAKE_LISTENING = `Escutar o "Ei ${NAME}"`;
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
const WIDGET_FULL = { width: 1280, height: 800 };
const TAB_FOR_THE_WIDGET = { width: 384, height: 600 };
const BACKDROPS = { dark: '#0b0d12', light: '#f4f1ea' } as const;
const AN_ANSWER_SPOKEN_MS = 1000 * 15; // 15 s
const HELD_LONGER_THAN_A_TAP_MS = 400;
const A_SLOW_TURN_ENDS_MS = 1000 * 25; // 25 s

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
  await expect
    .poll(async () => (await assistantOf(page)).view.status.state, { timeout: A_SLOW_TURN_ENDS_MS })
    .toBe('idle');
}

async function captionText(page: Page): Promise<string> {
  return (await assistantOf(page)).view.captions.map((caption) => caption.text).join('\n');
}

function stateLine(page: Page) {
  return page.getByRole('status');
}

async function openFace(page: Page, theme: 'dark' | 'light' = 'dark'): Promise<void> {
  await page.goto(`/assistant?theme=${theme}`);
  await expect(page.getByRole('heading', { level: 1, name: NAME })).toBeVisible();
}

async function volumePanelOf(page: Page) {
  const id = await page.getByRole('button', { name: 'Volume e voz' }).getAttribute('aria-controls');
  if (id === null) throw new Error('the volume arrow controls no panel');
  return page.locator(`[id="${id}"]`);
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

test('a tap turns the call on, and a phrase gets the answer: the states change and the caption shows both', async ({
  page,
}) => {
  await openFace(page);
  await page.getByRole('button', { name: 'Ligação' }).focus();
  await page.keyboard.press('Enter');
  await expect(stateLine(page)).toContainText(CALL_OPEN);
  await expect(page.getByRole('button', { name: 'Ligação' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await simulate(page, { kind: 'say', text: 'qual o seu humor', durationMs: 150 });
  await expect(stateLine(page)).toContainText('Falando');
  await expect(stateLine(page)).toContainText(AT_REST, { timeout: AN_ANSWER_SPOKEN_MS });
  await expect.poll(() => captionText(page)).toContain('qual o seu humor');
  await expect.poll(() => captionText(page)).toContain('Humor em 75 por cento.');
});

test('in an open conversation the face follows one spoken turn: rest, listening, thinking, speaking', async ({
  page,
}) => {
  await openFace(page);
  await ask(page, 'qual o seu humor');
  await expect(stateLine(page)).toContainText(AT_REST, { timeout: AN_ANSWER_SPOKEN_MS });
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
  await expect(stateLine(page)).toContainText('Falando');
  const seen = await page.evaluate(
    () => (window as unknown as { seenStates: string[] }).seenStates,
  );
  const order = ['Em conversa', 'Ouvindo', 'Pensando', 'Falando'].map((word) =>
    seen.findIndex((text) => text.includes(word)),
  );
  expect(order.every((index) => index >= 0)).toBe(true);
  expect([...order].sort((a, b) => a - b)).toEqual(order);
});

test('a model and an effort changed from outside show on the face without a reload', async ({
  page,
}) => {
  await openFace(page);
  await call(page, 'POST', '/settings', { assistant: { model: 'haiku', effort: 'low' } });
  await expect(page.getByRole('combobox', { name: 'Modelo' })).toHaveText('Haiku');
  await expect(page.getByRole('combobox', { name: 'Esforço' })).toHaveText('Baixo');
  await call(page, 'POST', '/settings', { assistant: { model: 'sonnet', effort: null } });
  await expect(page.getByRole('combobox', { name: 'Modelo' })).toHaveText('Sonnet');
});

test('at rest the face shows no control; the pointer and the keyboard bring them', async ({
  page,
}) => {
  await openFace(page);
  const opacity = () =>
    page.locator('[data-controls]').evaluate((element) => getComputedStyle(element).opacity);
  const pointer = (kind: 'pointerover' | 'pointerout') =>
    page.getByRole('heading', { level: 1, name: NAME }).evaluate((heading, type) => {
      heading.dispatchEvent(new PointerEvent(type, { bubbles: true, relatedTarget: null }));
    }, kind);
  await expect.poll(opacity).toBe('0');
  await expect(page.locator('[data-mode-mark]')).toHaveCount(0);
  await pointer('pointerover');
  await expect.poll(opacity).toBe('1');
  await pointer('pointerout');
  await expect.poll(opacity).toBe('0');
  await page.keyboard.press('Tab');
  await expect.poll(opacity).toBe('1');
});

test('holding the call button listens while it is held and speaks one phrase without a call', async ({
  page,
}) => {
  await openFace(page);
  const talk = page.getByRole('button', { name: 'Ligação' });
  await talk.hover();
  await page.mouse.down();
  await expect(stateLine(page)).toContainText('Ouvindo');
  expect((await assistantOf(page)).view.status.talk).toBe('hold');
  await simulate(page, { kind: 'say', text: 'oi', durationMs: 600 });
  // eslint-disable-next-line sonarjs/no-fixed-wait-in-tests -- holding longer than a tap is the behaviour under test
  await page.waitForTimeout(HELD_LONGER_THAN_A_TAP_MS);
  await page.mouse.up();
  await expect.poll(() => captionText(page)).toContain('Ouvi: oi.');
  expect((await assistantOf(page)).view.status.conversation).toBe('asleep');
  await expect(talk).toHaveAttribute('aria-pressed', 'false');
});

test('held, the call button takes the colour of the open call, and released it goes back', async ({
  page,
}) => {
  mkdirSync(SHOTS, { recursive: true });
  for (const theme of ['dark', 'light'] as const) {
    await openFace(page, theme);
    const talk = page.getByRole('button', { name: 'Ligação' });
    await talk.hover();
    const settledColor = () =>
      talk.evaluate((button) =>
        button.getAnimations().length === 0 ? getComputedStyle(button).color : '',
      );
    const colorOf = async () => {
      await expect.poll(settledColor).not.toBe('');
      return settledColor();
    };
    await expect(talk).toHaveAttribute('aria-pressed', 'false');
    const resting = await colorOf();
    await call(page, 'POST', '/assistant/talk', { action: 'tap' });
    await expect(talk).toHaveAttribute('aria-pressed', 'true');
    const openCall = await colorOf();
    await call(page, 'POST', '/assistant/talk', { action: 'tap' });
    await expect(talk).toHaveAttribute('aria-pressed', 'false');
    expect(openCall).not.toBe(resting);

    await page.mouse.down();
    await expect(talk).toHaveAttribute('aria-pressed', 'true');
    expect((await assistantOf(page)).view.status.talk).toBe('hold');
    await expect.poll(colorOf).toBe(openCall);
    await page.screenshot({ path: join(SHOTS, `panel-call-held-${theme}.png`) });
    // eslint-disable-next-line sonarjs/no-fixed-wait-in-tests -- holding longer than a tap is the behaviour under test
    await page.waitForTimeout(HELD_LONGER_THAN_A_TAP_MS);
    await page.mouse.up();
    await expect(talk).toHaveAttribute('aria-pressed', 'false');
    expect((await assistantOf(page)).view.status.conversation).toBe('asleep');
    await expect.poll(colorOf).toBe(resting);
    await calm(page);
  }
});

test('"para" over the voice of a finished answer stops it, it rests, and the rest of the answer stays written', async ({
  page,
}) => {
  await openFace(page);
  await ask(page, 'conta uma história');
  await expect(stateLine(page)).toContainText('Falando');
  await expect(page.getByRole('button', { name: 'Calar' })).toBeEnabled();
  await simulate(page, { kind: 'say', text: 'para', durationMs: 150 });
  await expect(stateLine(page)).toContainText(AT_REST);
  await expect
    .poll(async () => (await assistantOf(page)).view.captions.some((caption) => caption.cut))
    .toBe(true);
  await expect
    .poll(() => captionText(page), { timeout: 10_000 })
    .toContain('O resto da história ficava escrito na tela');
});

test('while its own turn thinks, the stop button reads Parar, and a click interrupts the work and rests', async ({
  page,
}) => {
  await openFace(page);
  await ask(page, 'pensa devagar');
  await expect(stateLine(page)).toContainText('Pensando');
  const stopWork = page.getByRole('button', { name: 'Parar' });
  await expect(stopWork).toBeEnabled();
  await stopWork.click();
  await expect(stateLine(page)).toContainText(AT_REST);
  await expect(page.getByRole('button', { name: 'Calar' })).toBeDisabled();
  const view = (await assistantOf(page)).view;
  expect(view.status.rootTurnRunning).toBe(false);
  const answer = view.captions.filter((caption) => caption.role === 'assistant').at(-1);
  expect(answer?.outcome).toBe('canceled');
  expect(answer?.text).not.toContain('Pensei devagar');
});

test('once the answer is done, Calar silences the voice and it rests', async ({ page }) => {
  await openFace(page);
  await ask(page, 'conta uma história');
  await expect(stateLine(page)).toContainText('Falando');
  await page.getByRole('button', { name: 'Calar' }).click();
  await expect(stateLine(page)).toContainText(AT_REST);
});

test('"para" while its own turn still works keeps showing thinking and waits as a request, and Parar ends both', async ({
  page,
}) => {
  await openFace(page);
  await ask(page, 'pensa devagar');
  await expect(stateLine(page)).toContainText('Pensando');
  await simulate(page, { kind: 'say', text: 'para', durationMs: 150 });
  const stopLine = async () =>
    (await assistantOf(page)).view.captions.findLast(
      (caption) => caption.role === 'person' && caption.text === 'para',
    )?.outcome;
  await expect.poll(stopLine).toBe('open');
  await expect(stateLine(page)).toContainText('Pensando');
  await page.getByRole('button', { name: 'Parar' }).click();
  await expect(stateLine(page)).toContainText(AT_REST);
  await expect.poll(stopLine).toBe('canceled');
});

test('with wake listening off the microphone is closed, the call opens it, and hanging up closes it again', async ({
  page,
}) => {
  await openFace(page);
  const callButton = page.getByRole('button', { name: 'Ligação' });
  await expect(page.getByRole('button', { name: WAKE_LISTENING })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  expect((await assistantOf(page)).view.status).toMatchObject({
    muted: true,
    microphoneOpen: false,
  });
  expect(await simulate(page, { kind: 'say', text: 'ninguém ouve', durationMs: 150 })).toBe(false);
  await callButton.focus();
  await page.keyboard.press('Enter');
  await expect(stateLine(page)).toContainText(CALL_OPEN);
  await expect.poll(async () => (await assistantOf(page)).view.status.microphoneOpen).toBe(true);
  expect(await simulate(page, { kind: 'say', text: 'qual o seu humor', durationMs: 150 })).toBe(
    true,
  );
  await expect(stateLine(page)).toContainText('Falando');
  await expect(stateLine(page)).toContainText(AT_REST, { timeout: AN_ANSWER_SPOKEN_MS });
  await callButton.focus();
  await page.keyboard.press('Enter');
  await expect(callButton).toHaveAttribute('aria-pressed', 'false');
  expect((await assistantOf(page)).view.status).toMatchObject({
    conversation: 'asleep',
    microphoneOpen: false,
  });
  expect(await simulate(page, { kind: 'say', text: 'mais uma', durationMs: 150 })).toBe(false);
});

test('the face has no mute and no switch of the call by voice; wake listening turned on from the face makes a wake open the call', async ({
  page,
}) => {
  await openFace(page);
  await expect(page.getByRole('button', { name: 'Mudo' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Chamada por voz' })).toHaveCount(0);
  expect(await simulate(page, { kind: 'wake' })).toBe(false);
  await expect(stateLine(page)).toContainText(AT_REST);
  const wakeListening = page.getByRole('button', { name: WAKE_LISTENING });
  await wakeListening.focus();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await assistantOf(page)).settings.wakeByVoice).toBe(true);
  await expect(wakeListening).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await assistantOf(page)).view.status.microphoneOpen).toBe(true);
  expect((await assistantOf(page)).view.status.conversation).toBe('asleep');
  expect(await simulate(page, { kind: 'wake' })).toBe(true);
  await expect(stateLine(page)).toContainText('Ouvindo');
  await expect(page.getByRole('button', { name: 'Ligação' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('the arrow beside the speaker opens the volume in percent, moved by keyboard', async ({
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

test('the speaker switches the voice in one click, keeps the volume, survives a reload, and the arrow opens the panel', async ({
  page,
}) => {
  await openFace(page);
  const speaker = page.getByRole('switch', { name: 'Voz' });
  const arrow = page.getByRole('button', { name: 'Volume e voz' });
  const drawingOf = async () => speaker.locator('svg').innerHTML();
  await expect(speaker).toHaveAttribute('aria-checked', 'true');
  const voiceOnDrawing = await drawingOf();
  await speaker.click();
  await expect.poll(async () => (await assistantOf(page)).settings.voiceOn).toBe(false);
  expect((await assistantOf(page)).settings.speechVolume).toBeCloseTo(0.8);
  await expect(speaker).toHaveAttribute('aria-checked', 'false');
  expect(await drawingOf()).not.toBe(voiceOnDrawing);
  await expect(arrow).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByText('Sem voz: a resposta vem só em texto.')).toBeVisible();
  await page.reload();
  await expect(speaker).toHaveAttribute('aria-checked', 'false');
  await speaker.focus();
  await page.keyboard.press('Space');
  await expect.poll(async () => (await assistantOf(page)).settings.voiceOn).toBe(true);
  expect((await assistantOf(page)).settings.speechVolume).toBeCloseTo(0.8);
  await expect(speaker).toHaveAttribute('aria-checked', 'true');
  await expect(speaker).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(arrow).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(arrow).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('slider', { name: 'Volume da voz' })).toHaveAttribute(
    'aria-valuetext',
    '80%',
  );
  await page.keyboard.press('Space');
  await expect(arrow).toHaveAttribute('aria-expanded', 'false');
});

test('switching the voice off while it speaks stops that speech, and the rest stays written', async ({
  page,
}) => {
  await openFace(page);
  await ask(page, 'conta uma história');
  await expect(stateLine(page)).toContainText('Falando');
  await page.getByRole('switch', { name: 'Voz' }).click();
  await expect(stateLine(page)).not.toContainText('Falando');
  await expect
    .poll(async () => (await assistantOf(page)).view.captions.some((caption) => caption.cut))
    .toBe(true);
  await expect
    .poll(() => captionText(page), { timeout: 10_000 })
    .toContain('O resto da história ficava escrito na tela');
});

test('with the voice off, nothing is spoken and the answer comes only as text', async ({
  page,
}) => {
  await openFace(page);
  await page.getByRole('button', { name: 'Volume e voz' }).click();
  await (await volumePanelOf(page)).getByRole('switch', { name: 'Voz' }).click();
  await expect(page.getByText('Sem voz: a resposta vem só em texto.')).toBeVisible();
  await ask(page, 'oi de novo');
  await expect.poll(() => captionText(page)).toContain('Ouvi: oi de novo.');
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

test('also open in Claude Code, the face shows no notice, the open button turns into show the terminal, and talking still works', async ({
  page,
}) => {
  await openFace(page);
  await simulate(page, { kind: 'hand_over', terminalId: 'terminal-x' });
  const show = page.getByRole('button', { name: 'Mostrar o terminal' });
  await expect(show).toBeAttached();
  await expect(
    page.getByText(
      'Também aberta no Claude Code. O que você fala ou digita aparece nos dois lugares.',
      {
        exact: true,
      },
    ),
  ).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Ligação' })).toBeEnabled();
  await simulate(page, { kind: 'hand_over', terminalId: null });
  await expect(show).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Abrir no Claude Code' })).toBeAttached();
  await expect(stateLine(page)).toContainText(AT_REST);
});

test('in a browser, the button shows the command that opens the conversation in Claude Code', async ({
  page,
}) => {
  await page.route(`${E2E_ORIGIN}/api/assistant/open-in-claude-code`, (route) =>
    route.fulfill({
      json: {
        terminalId: 'terminal-y',
        sessionId: 'conversa-1',
        opened: {
          terminalId: 'terminal-y',
          inVsCode: false,
          command: 'claude --resume conversa-1',
        },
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

type PosedState = Exclude<AssistantState, 'unavailable' | 'handed_over' | 'muted'>;

interface Pose {
  reach: (page: Page) => Promise<void>;
  lineSettlesMs: number;
}

const POSES: Record<PosedState, Pose> = {
  idle: { reach: () => Promise.resolve(), lineSettlesMs: 400 },
  listening: {
    reach: async (page) => {
      await call(page, 'POST', '/assistant/talk', { action: 'tap' });
      await simulate(page, { kind: 'say', text: 'oi', durationMs: 6000 });
    },
    lineSettlesMs: 1200,
  },
  thinking: {
    reach: async (page) => {
      await ask(page, 'pensa devagar');
      await reach(page, 'thinking');
    },
    lineSettlesMs: 800,
  },
  speaking: {
    reach: async (page) => {
      await ask(page, 'conta uma história');
      await reach(page, 'speaking');
    },
    lineSettlesMs: 1500,
  },
  waiting: {
    reach: async (page) => {
      await ask(page, 'me faz uma pergunta');
      await reach(page, 'waiting');
    },
    lineSettlesMs: 600,
  },
};

const POSED_STATES = Object.keys(POSES) as PosedState[];

async function pose(page: Page, { state, line }: { state: PosedState; line: Locator }) {
  await POSES[state].reach(page);
  await expect(line).toHaveAttribute('data-look', state);
  await page.clock.runFor(POSES[state].lineSettlesMs);
}

test('every state is captured in both themes, in the sidebar and in the floating window', async ({
  page,
}) => {
  test.setTimeout(1000 * 210);
  await page.clock.install();
  mkdirSync(SHOTS, { recursive: true });
  for (const theme of ['dark', 'light'] as const) {
    for (const [size, viewport] of [
      ['sidebar', SIDEBAR],
      ['floating', FLOATING],
    ] as const) {
      await page.setViewportSize(viewport);
      await openFace(page, theme);
      for (const state of POSED_STATES) {
        await calm(page);
        await pose(page, { state, line: page.locator('canvas') });
        await expect(stateLine(page)).toContainText(STATE_WORDS[state]);
        await expect(page.locator('canvas')).toHaveAttribute('data-look', state);
        await page.screenshot({ path: join(SHOTS, `${theme}-${size}-${state}.png`) });
      }
    }
  }
});

test('the new parts are captured in both themes: the volume open, the voice off, items waiting, handed over', async ({
  page,
}) => {
  test.setTimeout(1000 * 110);
  await page.clock.install();
  mkdirSync(SHOTS, { recursive: true });
  for (const theme of ['dark', 'light'] as const) {
    await page.setViewportSize(SIDEBAR);
    await calm(page);
    await call(page, 'POST', '/settings', { assistant: { voiceOn: true, speechVolume: 0.8 } });
    await openFace(page, theme);
    await page.getByRole('button', { name: 'Volume e voz' }).click();
    await page.screenshot({ path: join(SHOTS, `${theme}-sidebar-volume-open.png`) });
    const voice = (await volumePanelOf(page)).getByRole('switch', { name: 'Voz' });
    await voice.click();
    await expect(page.getByText('Sem voz: a resposta vem só em texto.')).toBeVisible();
    await expect(voice).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByRole('switch', { name: 'Voz' }).first()).toHaveAttribute(
      'aria-checked',
      'false',
    );
    await expect(voice).toBeEnabled();
    await waitUntilAnimationsEnd(page.locator('html'));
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
    await expect(page.getByRole('button', { name: 'Mostrar o terminal' })).toBeAttached();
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
      await page.clock.runFor(1200);
      await page.screenshot({ path: join(SHOTS, `${theme}-widget-compact-on-${name}.png`) });
      await page.setViewportSize(WIDGET_FULL);
      await page.clock.runFor(800);
      await waitUntilAnimationsEnd(page.frameLocator('iframe[title="widget"]').locator('html'));
      await page.screenshot({ path: join(SHOTS, `${theme}-widget-full-on-${name}.png`) });
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
  }
});

test('the widget draws the same line as the tab, in every state, side by side', async ({
  page,
}) => {
  test.setTimeout(1000 * 140);
  await page.clock.install();
  mkdirSync(SHOTS, { recursive: true });
  const drawingOf = (canvas: ReturnType<Page['locator']>) =>
    canvas.evaluate((element) => {
      const { renderer, look, rest, showing } = (element as HTMLCanvasElement).dataset;
      return { renderer, look, rest, showing };
    });
  for (const state of POSED_STATES) {
    await page.setViewportSize(TAB_FOR_THE_WIDGET);
    await calm(page);
    await openFace(page, 'dark');
    const tab = page.locator('canvas');
    await pose(page, { state, line: tab });
    const inTab = await drawingOf(tab);
    await tab.screenshot({ path: join(SHOTS, `line-${state}-tab.png`) });
    await page.setViewportSize(WIDGET_COMPACT);
    await calm(page);
    await openWidget(page, 'dark', BACKDROPS.light);
    const widget = page.frameLocator('iframe[title="widget"]').locator('canvas');
    await pose(page, { state, line: widget });
    const inWidget = await drawingOf(widget);
    await widget.screenshot({ path: join(SHOTS, `line-${state}-widget.png`) });
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    expect(inWidget, state).toEqual(inTab);
    expect(inTab.renderer).toBe('webgl');
  }
});
