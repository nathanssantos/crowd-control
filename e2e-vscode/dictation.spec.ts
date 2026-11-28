import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Locator, type Page, test } from '@playwright/test';
import type { FakeClaudeRecord } from './fake-claude.ts';
import {
  DICTATION_PROJECT,
  DICTATION_WAV,
  FAKE_CLAUDE_LOG,
  VSCODE_E2E_HOME,
  VSCODE_E2E_USER_DATA,
} from './playwright.config.ts';
import {
  closeEditor,
  crowdControlStatus,
  launchEditor,
  type LaunchedEditor,
  openTerminal,
  processesOfTheTestEditor,
  runCommand,
  saveShot,
} from './vscode.ts';
import { terminalSessionIds } from './service.ts';

const TRANSCRIPTION_MS = 1000 * 60 * 5; // 5 min
const FAKE_MICROPHONE = [
  '--use-fake-device-for-media-stream',
  '--use-fake-ui-for-media-stream',
  `--use-file-for-fake-audio-capture=${DICTATION_WAV}`,
  '--disable-features=AudioServiceOutOfProcess',
];
const SPOKEN_WORD = 'total';

let editor: LaunchedEditor | undefined;
let fakePid = 0;

test.describe.configure({ mode: 'serial' });

function window(): Page {
  if (!editor) throw new Error('the editor did not open');
  return editor.window;
}

function records(): FakeClaudeRecord[] {
  if (!existsSync(FAKE_CLAUDE_LOG)) return [];
  return readFileSync(FAKE_CLAUDE_LOG, 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as FakeClaudeRecord);
}

function ofTheSession(event: FakeClaudeRecord['event']): FakeClaudeRecord[] {
  return records().filter((entry) => entry.pid === fakePid && entry.event === event);
}

function typedText(): string {
  return (ofTheSession('typed').at(-1)?.text ?? '').toLowerCase();
}

function userSettings(): Record<string, unknown> {
  return JSON.parse(
    readFileSync(join(VSCODE_E2E_USER_DATA, 'User', 'settings.json'), 'utf8'),
  ) as Record<string, unknown>;
}

function session(): Locator {
  return window()
    .getByRole('tree', { name: 'Sessões' })
    .getByRole('treeitem', { name: /^Sessão sem título\./ });
}

function recordingStatus(): Locator {
  return window()
    .getByRole('status')
    .getByRole('button', { name: /^Gravando para a sessão Sessão sem título, em mesa\./ });
}

async function heardTheWord(): Promise<void> {
  await expect
    .poll(() => liveTranscript(), { timeout: TRANSCRIPTION_MS })
    .toMatch(new RegExp(`\\b${SPOKEN_WORD}\\b`, 'iu'));
}

async function liveTranscript(): Promise<string> {
  const texts = await window().locator('.xterm-decoration-container').allInnerTexts();
  return texts.join(' | ');
}

function dictationMark(): Locator {
  return window().locator('.terminal-voice.recording');
}

async function sessionAction(name: string): Promise<void> {
  await session().click();
  await session().getByRole('button', { name }).click();
}

test.beforeAll(async () => {
  editor = await launchEditor({
    folder: DICTATION_PROJECT,
    environment: { CROWD_CONTROL_HOME: VSCODE_E2E_HOME },
    chromiumFlags: FAKE_MICROPHONE,
  });
  await expect(crowdControlStatus(window())).toBeVisible();
});

test.afterAll(async () => {
  if (fakePid > 0) {
    process.kill(fakePid, 'SIGTERM');
    await expect.poll(terminalSessionIds).not.toContain(`fake-${String(fakePid)}`);
  }
  await closeEditor(editor);
  editor = undefined;
  await expect.poll(processesOfTheTestEditor).toEqual([]);
});

test('a claude session in a VS Code terminal gets the microphone under Sessões', async () => {
  const earlier = records().length;
  const startedHere = () =>
    records()
      .slice(earlier)
      .find((entry) => entry.event === 'started')?.pid ?? 0;
  await openTerminal(window(), 1);
  await window().keyboard.type('claude');
  await window().keyboard.press('Enter');
  await expect.poll(startedHere).toBeGreaterThan(0);
  fakePid = startedHere();
  await window().getByRole('tab', { name: 'Crowd Control' }).click();
  await expect(session()).toBeVisible();
  await session().click();
  await expect(session().getByRole('button', { name: 'Falar com esta sessão' })).toBeVisible();
});

test('preparing the dictation shows the state and changes a setting only on a click', async () => {
  expect(userSettings()).not.toHaveProperty('dictation.experimental.llmCleanup');
  await runCommand(window(), 'Crowd Control: Preparar o ditado');
  await expect(
    window().getByRole('option', {
      name: 'Ditado do VS Code: disponível nesta máquina, no próprio computador.',
    }),
  ).toBeVisible();
  await expect(
    window().getByRole('option', { name: /^Idioma \(agents\.voice\.language\): automático\./ }),
  ).toBeVisible();
  await saveShot(window(), 'dictation-setup');
  expect(userSettings()).not.toHaveProperty('dictation.experimental.llmCleanup');
  await window()
    .getByRole('option', { name: /^Desligar a limpeza do texto/ })
    .click();
  await expect.poll(() => userSettings()['dictation.experimental.llmCleanup']).toBe(false);
  expect(userSettings()).not.toHaveProperty('agents.voice.language');
});

test('the microphone on the session focuses its terminal, and the spoken words land there without Enter', async () => {
  test.setTimeout(TRANSCRIPTION_MS + 1000 * 60);
  await openTerminal(window(), 2);
  await sessionAction('Falar com esta sessão');
  await expect(window().getByRole('textbox', { name: /^Terminal 1, / })).toBeFocused();
  await expect(dictationMark()).toBeVisible();
  await expect(recordingStatus()).toBeVisible();
  await heardTheWord();
  await saveShot(window(), 'dictation-recording');
  await sessionAction('Parar de gravar');
  await expect(dictationMark()).toHaveCount(0);
  await expect(recordingStatus()).toHaveCount(0);
  await expect.poll(typedText).toContain(SPOKEN_WORD);
  expect(ofTheSession('input')).toEqual([]);
  await saveShot(window(), 'dictation-stopped');
});

test('the keys toggle the dictation in the focused terminal, and the status bar item stops it', async () => {
  const terminal = window().getByRole('textbox', { name: /^Terminal 1, / });
  await terminal.focus();
  await window().keyboard.press('Alt+Meta+V');
  await expect(dictationMark()).toBeVisible();
  await expect(recordingStatus()).toBeVisible();
  await heardTheWord();
  await recordingStatus().click();
  await expect(dictationMark()).toHaveCount(0);
  await expect(recordingStatus()).toHaveCount(0);
  await terminal.focus();
  await window().keyboard.press('Alt+Meta+V');
  await expect(dictationMark()).toBeVisible();
  await heardTheWord();
  await window().keyboard.press('Alt+Meta+V');
  await expect(dictationMark()).toHaveCount(0);
  await expect(recordingStatus()).toHaveCount(0);
  expect(ofTheSession('input')).toEqual([]);
});
