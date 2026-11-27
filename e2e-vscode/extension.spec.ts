import { expect, type Locator, type Page, test } from '@playwright/test';
import { VSCODE_E2E_HOME, VSCODE_E2E_PORT, VSCODE_E2E_PROJECT } from './playwright.config.ts';
import { registerProject, terminalSessionIds } from './service.ts';
import {
  FIRST_PROMPT,
  PERMISSION_COMMAND,
  QUESTION,
  sendStep,
  type Step,
} from './session-simulator.ts';
import {
  closeEditor,
  crowdControlStatus,
  launchEditor,
  type LaunchedEditor,
  processesOfTheTestEditor,
  saveShot,
} from './vscode.ts';

const TARGET = { home: VSCODE_E2E_HOME, port: VSCODE_E2E_PORT };
const SESSION = { sessionId: 'sim-vscode-1', cwd: VSCODE_E2E_PROJECT };

test.describe.configure({ mode: 'serial' });

let editor: LaunchedEditor | undefined;

function window(): Page {
  if (!editor) throw new Error('the editor did not open');
  return editor.window;
}

function statusItem(): Locator {
  return crowdControlStatus(window());
}

function needsYou(): Locator {
  return window().getByRole('tree', { name: 'Precisa de você' });
}

function sessions(): Locator {
  return window().getByRole('tree', { name: 'Sessões' });
}

async function simulate(...steps: Step[]): Promise<void> {
  for (const step of steps) await sendStep(TARGET, SESSION, step);
}

test.beforeAll(async () => {
  await registerProject(VSCODE_E2E_PROJECT, 'Loja');
  editor = await launchEditor({
    folder: VSCODE_E2E_PROJECT,
    environment: { CROWD_CONTROL_HOME: VSCODE_E2E_HOME },
  });
});

test.afterAll(async () => {
  await closeEditor(editor);
  editor = undefined;
  await expect.poll(processesOfTheTestEditor).toEqual([]);
});

test('the extension activates and its container shows both views', async () => {
  await expect(statusItem()).toHaveAccessibleName('Crowd Control: Nada espera por você.');
  await window().getByRole('tab', { name: 'Crowd Control' }).click();
  await expect(window().getByRole('heading', { level: 3, name: 'Precisa de você' })).toBeVisible();
  await expect(window().getByRole('heading', { level: 3, name: 'Sessões' })).toBeVisible();
  await expect(window().getByText('Nada espera por você.', { exact: true })).toBeVisible();
  await expect(
    window().getByText('Nenhuma sessão aberta no terminal.', { exact: true }),
  ).toBeVisible();
  await saveShot(window(), 'empty');
});

test('a simulated session appears under Sessões, inside its project', async () => {
  await simulate('start', 'work');
  await expect(sessions().getByRole('treeitem', { name: 'Loja. 1 sessão.' })).toBeVisible();
  await expect(
    sessions().getByRole('treeitem', { name: new RegExp(`^${FIRST_PROMPT}\\. Trabalhando\\.`) }),
  ).toBeVisible();
  await expect(needsYou().getByRole('treeitem')).toHaveCount(0);
  await saveShot(window(), 'session-working');
});

test('a question goes to Precisa de você and the status bar counts it', async () => {
  await simulate('ask');
  await expect(
    needsYou().getByRole('treeitem', { name: new RegExp(`^Pergunta: ${escaped(QUESTION)}`) }),
  ).toBeVisible();
  await expect(statusItem()).toHaveAccessibleName('Crowd Control: 1 coisa espera por você.');
  await expect(
    sessions().getByRole('treeitem', { name: new RegExp(`^${FIRST_PROMPT}\\. Espera você\\.`) }),
  ).toBeVisible();
  await saveShot(window(), 'question');
});

test('a permission shows the exact command, and the answer clears it', async () => {
  await simulate('answer', 'permission');
  await expect(
    needsYou().getByRole('treeitem', {
      name: `Permissão: ${PERMISSION_COMMAND}. Sessão ${FIRST_PROMPT}.`,
    }),
  ).toBeVisible();
  await saveShot(window(), 'permission');
  await simulate('answer', 'finish');
  await expect(needsYou().getByRole('treeitem')).toHaveCount(0);
  await expect(
    sessions().getByRole('treeitem', { name: new RegExp(`^${FIRST_PROMPT}\\. Pronta\\.`) }),
  ).toBeVisible();
  await expect(statusItem()).toHaveAccessibleName('Crowd Control: Nada espera por você.');
});

test('when the session ends, both views are empty', async () => {
  await simulate('end');
  await expect.poll(terminalSessionIds).toEqual([]);
  await expect(sessions().getByRole('treeitem')).toHaveCount(0);
  await expect(
    window().getByText('Nenhuma sessão aberta no terminal.', { exact: true }),
  ).toBeVisible();
  await expect(window().getByText('Nada espera por você.', { exact: true })).toBeVisible();
  await saveShot(window(), 'ended');
});

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
