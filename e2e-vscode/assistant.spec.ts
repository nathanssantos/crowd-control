import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type FrameLocator, type Locator, type Page, test } from '@playwright/test';
import {
  assistantOf,
  assistantsOf,
  changeAssistant,
  simulate,
  talk,
  untilState,
} from './assistant-simulator.ts';
import { VSCODE_E2E_DIRECTORY, VSCODE_E2E_HOME, VSCODE_E2E_PORT } from './playwright.config.ts';
import {
  closeEditor,
  escaped,
  launchEditor,
  type LaunchedEditor,
  processesOfTheTestEditor,
  runCommand,
  saveShot,
} from './vscode.ts';

const TARGET = { home: VSCODE_E2E_HOME, port: VSCODE_E2E_PORT };
const PROJECT = join(VSCODE_E2E_DIRECTORY, 'projects', 'estudio');
const NAME = 'Case';
const AT_REST = /Pronto|Em conversa, pode falar/;
const CALL_OPEN = 'Em conversa, pode falar';
const WAKE_LISTENING = `Escutar o "Ei ${NAME}"`;
const SHORT_PHRASE_MS = 150;
const OTHER_NAME = 'Plex';

test.describe.configure({ mode: 'serial' });

let editor: LaunchedEditor | undefined;

function window(): Page {
  if (!editor) throw new Error('the editor did not open');
  return editor.window;
}

function face(): FrameLocator {
  return window()
    .locator('iframe.webview.ready[src*="purpose=webviewView"]')
    .contentFrame()
    .frameLocator('iframe#active-frame')
    .frameLocator('iframe#screen');
}

async function captionText(): Promise<string> {
  return (await assistantOf(TARGET)).view.captions.map((caption) => caption.text).join('\n');
}

async function wasCut(): Promise<boolean> {
  return (await assistantOf(TARGET)).view.captions.some((caption) => caption.cut);
}

function assistantButton(name = NAME): Locator {
  return window().getByRole('button', { name: new RegExp(`^${escaped(name)}, `) });
}

function notice(kind: 'Info' | 'Warning', text: string): Locator {
  const announced = new RegExp(`^${kind}: ${escaped(text)}`);
  return window()
    .getByRole('dialog', { name: announced })
    .or(window().getByRole('alert').filter({ hasText: announced }))
    .first();
}

async function command(title: string): Promise<void> {
  await window()
    .locator('.part.editor')
    .click({ position: { x: 40, y: 40 } });
  await runCommand(window(), title);
}

async function calm(): Promise<void> {
  if ((await assistantOf(TARGET)).view.status.conversation === 'open') await talk(TARGET, 'tap');
  await untilState(TARGET, 'idle');
}

test.beforeAll(async () => {
  mkdirSync(PROJECT, { recursive: true });
  writeFileSync(join(PROJECT, 'README.md'), '# Estúdio\n');
  await changeAssistant(TARGET, {
    name: NAME,
    wakeByVoice: false,
    voiceOn: true,
    speechVolume: 0.8,
  });
  await calm();
  editor = await launchEditor({
    folder: PROJECT,
    environment: { CROWD_CONTROL_HOME: VSCODE_E2E_HOME },
  });
  await window().getByRole('tab', { name: 'Crowd Control' }).click();
});

test.afterAll(async () => {
  await closeEditor(editor);
  editor = undefined;
  await expect.poll(processesOfTheTestEditor).toEqual([]);
});

test('the face is the first view of the container, open, titled with the configured name', async () => {
  await expect(face().getByRole('heading', { level: 1, name: NAME })).toBeVisible();
  await expect(window().locator('.pane-header').first()).toHaveAttribute(
    'aria-label',
    new RegExp(`^${NAME}`),
  );
  await expect(face().locator('canvas')).toHaveAttribute('data-renderer', 'webgl');
  await expect(window().getByRole('button', { name: `${NAME} Section` })).toBeVisible();
  await expect(assistantButton()).toBeVisible();
  await saveShot(window(), 'assistant-view');
});

test('Cmd+V on the clicked face reaches the page of the face as a paste, without reading the clipboard here', async () => {
  const page = face().locator('html');
  await page.evaluate(() => {
    const counted = globalThis as unknown as { pastes: number };
    counted.pastes = 0;
    globalThis.addEventListener(
      'paste',
      (event: Event) => {
        counted.pastes += 1;
        event.stopImmediatePropagation();
      },
      { capture: true },
    );
  });
  await face().locator('[data-face]').click();
  await window().keyboard.press('Meta+KeyV');
  await expect
    .poll(() => page.evaluate(() => (globalThis as unknown as { pastes: number }).pastes))
    .toBe(1);
  await window()
    .locator('.part.editor')
    .click({ position: { x: 40, y: 40 } });
});

test('the talk shortcut turns the call on, a simulated phrase gets an answer, the tab shows no messages, and the states change', async () => {
  await window().keyboard.press('Control+Alt+KeyA');
  await expect(face().getByRole('status')).toContainText(CALL_OPEN);
  await simulate(TARGET, { kind: 'say', text: 'qual o seu humor', durationMs: 150 });
  await expect(face().getByRole('status')).toContainText('Falando');
  await expect(face().getByRole('status')).toContainText(AT_REST, { timeout: 15_000 });
  await expect.poll(captionText).toContain('Humor em 75 por cento.');
  await expect(face().getByRole('region', { name: 'Legenda' })).toHaveCount(0);
  await calm();
});

test('"para" over the simulated voice of a finished answer stops it, and the rest stays written', async () => {
  await talk(TARGET, 'tap');
  await simulate(TARGET, { kind: 'say', text: 'conta uma história', durationMs: 150 });
  await expect(face().getByRole('status')).toContainText('Falando');
  await saveShot(window(), 'assistant-speaking');
  await expect(face().getByRole('button', { name: 'Calar' })).toBeEnabled();
  await simulate(TARGET, { kind: 'say', text: 'para', durationMs: 150 });
  await expect(face().getByRole('status')).toContainText(AT_REST);
  await expect.poll(wasCut).toBe(true);
  await expect
    .poll(captionText, { timeout: 10_000 })
    .toContain('O resto da história ficava escrito na tela');
  await calm();
});

test('the mute shortcut toggles wake listening, and the talk shortcut toggles the call', async () => {
  const status = async () => (await assistantOf(TARGET)).view.status;
  await window().keyboard.press('Control+Alt+KeyM');
  await expect(notice('Info', `${NAME} está escutando o "Ei ${NAME}".`)).toBeVisible();
  await expect(face().getByRole('button', { name: WAKE_LISTENING })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect.poll(async () => (await status()).microphoneOpen).toBe(true);
  await window().keyboard.press('Control+Alt+KeyM');
  await expect(
    notice('Info', `${NAME} não está escutando: o microfone fica fechado.`),
  ).toBeVisible();
  await expect.poll(async () => (await status()).microphoneOpen).toBe(false);
  await expect(assistantButton()).toHaveAccessibleName(new RegExp(`^${NAME}, microfone fechado`));
  await window().keyboard.press('Control+Alt+KeyA');
  await expect(face().getByRole('button', { name: 'Ligação' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(await status()).toMatchObject({ conversation: 'open', microphoneOpen: true });
  await window().keyboard.press('Control+Alt+KeyA');
  await expect(face().getByRole('button', { name: 'Ligação' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  expect(await status()).toMatchObject({ conversation: 'asleep', microphoneOpen: false });
});

test('with wake listening off a simulated wake does nothing, and the call button turns the call on', async () => {
  expect(await simulate(TARGET, { kind: 'wake' })).toBe(false);
  await expect(face().getByRole('status')).toContainText(AT_REST);
  await face().getByRole('button', { name: 'Ligação' }).click();
  await expect(face().getByRole('status')).toContainText(CALL_OPEN);
  await calm();
});

test('renaming in the settings changes the title, the button, the face and the notices', async () => {
  await command('Notifications: Clear All Notifications');
  await changeAssistant(TARGET, { name: OTHER_NAME });
  await expect(assistantButton(OTHER_NAME)).toBeVisible();
  await expect(window().getByRole('button', { name: `${OTHER_NAME} Section` })).toBeVisible();
  await expect(face().getByRole('heading', { level: 1, name: OTHER_NAME })).toBeVisible();
  await command('Crowd Control: Ligar ou desligar a escuta da chamada por voz');
  await expect(notice('Info', `${OTHER_NAME} está escutando o "Ei ${OTHER_NAME}".`)).toBeVisible();
  await calm();
  await changeAssistant(TARGET, { name: NAME, wakeByVoice: false });
  await expect(assistantButton()).toBeVisible();
});

test('an edit of the persona reaches the next turn of the simulated brain, and a broken header keeps the last valid one', async () => {
  await command('Crowd Control: Editar a personalidade');
  await expect(window().getByRole('tab', { name: /^assistant\.md/ })).toBeVisible();
  const { persona } = (await assistantOf(TARGET)).view;
  if (persona === null) throw new Error('the service read no persona');
  writeFileSync(persona.path, '---\nhonestidade: 95\nhumor: 40\n---\nVocê é {nome}.\n');
  await talk(TARGET, 'tap');
  await simulate(TARGET, { kind: 'say', text: 'qual o seu humor', durationMs: 150 });
  await expect.poll(captionText).toContain('Humor em 40 por cento. Honestidade em 95 por cento.');
  await calm();
  writeFileSync(persona.path, '---\nhonestidade: 95\nhumor: quarenta\n---\nVocê é {nome}.\n');
  await expect(face().getByRole('alert')).toContainText('erro na linha 3', { timeout: 10_000 });
  await talk(TARGET, 'tap');
  await simulate(TARGET, { kind: 'say', text: 'e o humor agora', durationMs: 150 });
  await expect
    .poll(async () => (await assistantOf(TARGET)).view.captions.at(-1)?.text ?? '')
    .toContain('Humor em 40 por cento.');
  await saveShot(window(), 'assistant-persona-problem');
  await command('Crowd Control: Restaurar a personalidade padrão');
  await expect(notice('Info', `A personalidade de ${NAME} voltou ao padrão.`)).toBeVisible();
  await calm();
});

test('the volume opens from the speaker button, and the voice switch turns the voice off', async () => {
  await face().getByRole('button', { name: 'Volume e voz' }).click();
  const slider = face().getByRole('slider', { name: 'Volume da voz' });
  await expect(slider).toHaveAttribute('aria-valuetext', '80%');
  await slider.focus();
  await window().keyboard.press('ArrowLeft');
  await expect.poll(async () => (await assistantOf(TARGET)).settings.speechVolume).toBe(0.79);
  const panel = await face()
    .getByRole('button', { name: 'Volume e voz' })
    .getAttribute('aria-controls');
  if (panel === null) throw new Error('the volume arrow controls no panel');
  const voice = face().locator(`[id="${panel}"]`).getByRole('switch', { name: 'Voz' });
  await voice.click();
  await expect.poll(async () => (await assistantOf(TARGET)).settings.voiceOn).toBe(false);
  await expect(voice).toHaveAttribute('aria-checked', 'false');
  await expect(face().getByText('Sem voz: a resposta vem só em texto.')).toBeVisible();
  await saveShot(window(), 'assistant-volume');
  await changeAssistant(TARGET, { voiceOn: true, speechVolume: 0.8 });
  await face().getByRole('button', { name: 'Volume e voz' }).click();
});

test('an item that waits is shown, the service hears it was shown, and a click approves it', async () => {
  await simulate(TARGET, {
    kind: 'propose',
    summary: 'Mudar o modelo para o Opus',
    gateClass: 'authorize',
    setting: { key: 'model', before: 'sonnet', after: 'opus' },
  });
  const waiting = face().getByRole('region', { name: 'Esperando a sua autorização' });
  await expect(waiting.getByRole('listitem', { name: 'Mudar o modelo para o Opus' })).toContainText(
    'De sonnet para opus',
  );
  await waiting
    .getByRole('listitem', { name: 'Mudar o modelo para o Opus' })
    .scrollIntoViewIfNeeded();
  await expect.poll(async () => (await assistantOf(TARGET)).view.items[0]?.state).toBe('shown');
  await saveShot(window(), 'assistant-items');
  await waiting.getByRole('button', { name: 'Aprovar: Mudar o modelo para o Opus' }).click();
  await expect.poll(async () => (await assistantOf(TARGET)).view.items).toEqual([]);
});

test('also open in Claude Code, the status bar says so, the face shows the terminal button, and talking still works', async () => {
  await simulate(TARGET, { kind: 'hand_over', terminalId: 'terminal-x' });
  const show = face().getByRole('button', { name: 'Mostrar o terminal' });
  await expect(show).toBeAttached();
  await expect(face().getByRole('button', { name: 'Ligação' })).toBeEnabled();
  await expect(assistantButton()).toHaveAccessibleName(
    `${NAME}, microfone fechado. Também aberta no Claude Code. O que você fala ou digita aparece nos dois lugares. Abrir a cara.`,
  );
  await saveShot(window(), 'assistant-handed-over');
  await simulate(TARGET, { kind: 'hand_over', terminalId: null });
  await expect(show).toHaveCount(0);
});

test('after the call the conversation stays open: a second phrase needs no name, until the silence closes it', async () => {
  await changeAssistant(TARGET, { wakeByVoice: true, conversationIdleSeconds: 5 });
  await calm();
  expect(await simulate(TARGET, { kind: 'wake' })).toBe(true);
  await simulate(TARGET, { kind: 'say', text: 'qual é o placar', durationMs: 150 });
  await expect(face().getByRole('status')).toContainText('Em conversa, pode falar');
  await simulate(TARGET, { kind: 'say', text: 'e o tempo amanhã', durationMs: 150 });
  await expect.poll(captionText).toContain('Ouvi: e o tempo amanhã.');
  await saveShot(window(), 'assistant-conversation-open');
  await expect
    .poll(async () => (await assistantOf(TARGET)).view.status.conversation, { timeout: 15_000 })
    .toBe('asleep');
  await simulate(TARGET, { kind: 'say', text: 'e depois de dormir', durationMs: SHORT_PHRASE_MS });
  await window().waitForTimeout(SHORT_PHRASE_MS * 4);
  await simulate(TARGET, { kind: 'wake' });
  await simulate(TARGET, { kind: 'say', text: 'acordei de novo', durationMs: 150 });
  await expect.poll(captionText).toContain('Ouvi: acordei de novo.');
  expect(await captionText()).not.toContain('e depois de dormir');
  await changeAssistant(TARGET, { wakeByVoice: false, conversationIdleSeconds: 30 });
});

test('using the assistant from a window on another folder moves the front with no notice of the change, in VS Code or on the face', async () => {
  if (!editor) throw new Error('the editor did not open');
  mkdirSync(join(PROJECT, '.claude'), { recursive: true });
  writeFileSync(
    join(PROJECT, '.claude', 'assistant.md'),
    '---\nname: Estúdio\nhonestidade: 90\nhumor: 75\n---\nVocê é {nome}.\n',
  );
  await expect
    .poll(async () => (await assistantsOf(TARGET)).map((each) => each.name))
    .toContain('Estúdio');
  const changed = /Você passa a conversar com/;
  const front = async () => (await assistantOf(TARGET)).view.front;
  const opened = editor.app.waitForEvent('window');
  await command('New Window');
  const other = await opened;
  const otherButton = other.getByRole('button', { name: new RegExp(`^${NAME}, `) });
  await otherButton.click();
  await expect.poll(front).not.toBe(PROJECT);
  await assistantButton().click();
  await expect.poll(front).toBe(PROJECT);
  await expect(window().getByText(changed)).toHaveCount(0);
  await expect(face().getByText(changed)).toHaveCount(0);
  await saveShot(window(), 'assistant-changed');
  await otherButton.click();
  await expect.poll(front).not.toBe(PROJECT);
  await expect(other.getByText(changed)).toHaveCount(0);
  await other.close();
});

test('without the helper the button brings the face back to the side bar; with it, it shows and hides the native window', async () => {
  await command('View: Close Primary Side Bar');
  await expect(window().locator('.part.sidebar')).toBeHidden();
  await assistantButton().click();
  await expect(window().locator('.part.sidebar')).toBeVisible();
  await expect(face().getByRole('heading', { level: 1, name: NAME })).toBeVisible();
  await simulate(TARGET, { kind: 'helper', installed: true });
  await assistantButton().click();
  await expect
    .poll(async () => (await assistantOf(TARGET)).view.status.window)
    .toMatchObject({
      available: true,
      visible: true,
    });
  await assistantButton().click();
  await expect.poll(async () => (await assistantOf(TARGET)).view.status.window.visible).toBe(false);
  await simulate(TARGET, { kind: 'helper', installed: false });
});
