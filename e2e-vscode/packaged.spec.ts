import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { serviceRecordSchema, type ServiceRecord } from '@crowd-control/protocol';
import { expect, test } from '@playwright/test';
import {
  PACKAGED_E2E_CLAUDE_HOME,
  PACKAGED_E2E_DIRECTORY,
  PACKAGED_E2E_EXTENSIONS,
  PACKAGED_E2E_HOME,
  PACKAGED_E2E_PORT,
  PACKAGED_E2E_PROJECT,
  PACKAGED_E2E_USER_DATA,
  PACKAGED_VSIX,
} from './playwright.config.ts';
import { FIRST_PROMPT, sendStep, type SimulatedSession } from './session-simulator.ts';
import {
  closeEditor,
  crowdControlStatus,
  type EditorProfile,
  installPackagedExtension,
  launchEditor,
  type LaunchedEditor,
  processesOfTheTestEditor,
  saveShot,
} from './vscode.ts';

const FIRST_START_MS = 1000 * 60 * 2; // 2 min
const TARGET = { home: PACKAGED_E2E_HOME, port: PACKAGED_E2E_PORT };
const SESSION: SimulatedSession = {
  sessionId: 'sessao-do-pacote',
  cwd: PACKAGED_E2E_PROJECT,
  prompt: FIRST_PROMPT,
};
const TIMINGS_FILE = join(PACKAGED_E2E_DIRECTORY, 'timings.json');

function profile(userData: string): EditorProfile {
  return {
    userData,
    extensions: PACKAGED_E2E_EXTENSIONS,
    development: false,
  };
}

const [FIRST, SECOND] = PACKAGED_E2E_USER_DATA.map(profile) as [EditorProfile, EditorProfile];
const editors = new Map<EditorProfile, LaunchedEditor>();

function open(which: EditorProfile): Promise<LaunchedEditor> {
  return launchEditor({
    folder: PACKAGED_E2E_PROJECT,
    profile: which,
    environment: {
      CROWD_CONTROL_HOME: PACKAGED_E2E_HOME,
      CLAUDE_CONFIG_DIR: PACKAGED_E2E_CLAUDE_HOME,
    },
  }).then((editor) => {
    editors.set(which, editor);
    return editor;
  });
}

async function close(which: EditorProfile): Promise<void> {
  await closeEditor(editors.get(which));
  editors.delete(which);
  await expect.poll(() => processesOfTheTestEditor(which.userData)).toEqual([]);
}

function announced(): ServiceRecord | undefined {
  try {
    return serviceRecordSchema.parse(
      JSON.parse(readFileSync(join(PACKAGED_E2E_HOME, 'service.json'), 'utf8')),
    );
  } catch {
    return undefined;
  }
}

function listeners(): string[] {
  try {
    return execFileSync(
      'lsof',
      ['-nP', `-iTCP:${String(PACKAGED_E2E_PORT)}`, '-sTCP:LISTEN', '-t'],
      {
        encoding: 'utf8',
      },
    )
      .trim()
      .split('\n')
      .filter((line) => line !== '');
  } catch {
    return [];
  }
}

function serviceLog(): string {
  const path = join(PACKAGED_E2E_HOME, 'service.log');
  return existsSync(path) ? readFileSync(path, 'utf8') : '';
}

function extensionLog(which: EditorProfile): string {
  const logs = join(which.userData, 'logs');
  return readdirSync(logs, { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith(join('crowd-control.crowd-control', 'Crowd Control.log')))
    .map((path) => readFileSync(join(logs, path), 'utf8'))
    .join('\n');
}

function connected(editor: LaunchedEditor) {
  return expect(crowdControlStatus(editor.window)).toHaveAccessibleName(
    'Crowd Control: Nada espera por você.',
    { timeout: FIRST_START_MS },
  );
}

const timings: Record<string, number> = {};

test.describe.configure({ mode: 'serial' });

test.afterAll(async () => {
  for (const which of [...editors.keys()]) await close(which);
  writeFileSync(TIMINGS_FILE, `${JSON.stringify(timings, null, 2)}\n`);
  const service = announced();
  if (service) {
    try {
      process.kill(service.pid, 'SIGTERM');
    } catch {
      return;
    }
  }
  await expect.poll(listeners).toEqual([]);
});

function whatTheWindowSaid(log: string): 'started' | 'waited' | 'neither' {
  if (log.includes('Subi o serviço com:')) return 'started';
  if (log.includes('Outra janela está subindo')) return 'waited';
  return 'neither';
}

test('the packaged extension installs into the test profile only', () => {
  expect(existsSync(PACKAGED_VSIX)).toBe(true);
  timings.vsixBytes = readFileSync(PACKAGED_VSIX).byteLength;
  timings.installMs = installPackagedExtension(PACKAGED_VSIX, FIRST);
  const installed = execFileSync('ls', [PACKAGED_E2E_EXTENSIONS], { encoding: 'utf8' });
  expect(installed).toMatch(/crowd-control\.crowd-control-\d/u);
});

test('two windows opened at the same moment start one service between them', async () => {
  test.setTimeout(FIRST_START_MS * 2);
  expect(announced()).toBeUndefined();
  const started = Date.now();
  const [first, second] = await Promise.all([open(FIRST), open(SECOND)]);
  await Promise.all([connected(first), connected(second)]);
  timings.firstActivationMs = Date.now() - started;
  expect(listeners()).toHaveLength(1);
  expect(listeners()).toEqual([String(announced()?.pid)]);
  expect(serviceLog().match(/Crowd Control is running/gu)).toHaveLength(1);
  expect(serviceLog()).not.toContain('EADDRINUSE');
  const said = [extensionLog(FIRST), extensionLog(SECOND)].map(whatTheWindowSaid);
  expect(said.toSorted()).toEqual(['started', 'waited']);
  expect(existsSync(join(PACKAGED_E2E_HOME, 'service.lock'))).toBe(false);
  await saveShot(first.window, 'packaged-two-windows');
});

test('the folder of the window becomes a project, and its session shows under Sessões', async () => {
  const editor = editors.get(FIRST);
  if (!editor) throw new Error('the first window is not open');
  await expect
    .poll(async () => {
      try {
        await sendStep(TARGET, SESSION, 'start');
        return 'sent';
      } catch (error) {
        return String(error);
      }
    })
    .toBe('sent');
  await sendStep(TARGET, SESSION, 'work');
  await editor.window.getByRole('tab', { name: 'Crowd Control' }).click();
  const sessions = editor.window.getByRole('tree', { name: 'Sessões' });
  await expect(sessions.getByRole('treeitem', { name: 'balcao. 1 sessão.' })).toBeVisible();
  await saveShot(editor.window, 'packaged-session');
});

test('closing every window leaves the service running, and reopening loses nothing', async () => {
  const service = announced();
  await close(FIRST);
  await close(SECOND);
  expect(listeners()).toEqual([String(service?.pid)]);
  const started = Date.now();
  const editor = await open(FIRST);
  await connected(editor);
  timings.reopenActivationMs = Date.now() - started;
  await editor.window.getByRole('tab', { name: 'Crowd Control' }).click();
  const sessions = editor.window.getByRole('tree', { name: 'Sessões' });
  await expect(sessions.getByRole('treeitem', { name: 'balcao. 1 sessão.' })).toBeVisible();
  await expect(
    sessions.getByRole('treeitem', { name: new RegExp(`^${FIRST_PROMPT}\\. Trabalhando\\.`, 'u') }),
  ).toBeVisible();
  expect(announced()).toEqual(service);
  await saveShot(editor.window, 'packaged-reopened');
});
