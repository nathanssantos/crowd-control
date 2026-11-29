import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Locator, type Page, test } from '@playwright/test';
import {
  VSCODE_E2E_DIRECTORY,
  VSCODE_E2E_HOME,
  VSCODE_E2E_PORT,
  VSCODE_E2E_PROJECT,
} from './playwright.config.ts';
import { checkPendings, registerProject, terminalSessionIds } from './service.ts';
import {
  FIRST_PROMPT,
  PERMISSION_COMMAND,
  QUESTION,
  sendStep,
  type SimulatedSession,
  type Step,
} from './session-simulator.ts';
import {
  closeEditor,
  crowdControlStatus,
  escaped,
  openTerminal as openTerminalIn,
  runCommand as runCommandIn,
  launchEditor,
  type LaunchedEditor,
  processesOfTheTestEditor,
  saveShot,
} from './vscode.ts';

const TARGET = { home: VSCODE_E2E_HOME, port: VSCODE_E2E_PORT };
const SESSION: SimulatedSession = {
  sessionId: 'sim-vscode-1',
  cwd: VSCODE_E2E_PROJECT,
  termProgram: 'vscode',
};
const SHELL_PID_FILE = join(VSCODE_E2E_DIRECTORY, 'terminal-2.pid');

test.describe.configure({ mode: 'serial' });

let editor: LaunchedEditor | undefined;
let projectId = '';

function window(): Page {
  if (!editor) throw new Error('the editor did not open');
  return editor.window;
}

function statusItem(page: Page = window()): Locator {
  return crowdControlStatus(page);
}

function needsYou(page: Page = window()): Locator {
  return page.getByRole('tree', { name: 'Precisa de você' });
}

function sessions(): Locator {
  return window().getByRole('tree', { name: 'Sessões' });
}

function noticeAbout(title: string, page: Page = window()): Locator {
  return page.getByRole('dialog', {
    name: new RegExp(`^Info: Loja: ${escaped(title)} pergunta no terminal`),
  });
}

async function simulate(session: SimulatedSession, ...steps: Step[]): Promise<void> {
  for (const step of steps) await sendStep(TARGET, session, step);
}

function runCommand(title: string): Promise<void> {
  return runCommandIn(window(), title);
}

function openTerminal(number: number): Promise<Locator> {
  return openTerminalIn(window(), number);
}

test.beforeAll(async () => {
  projectId = await registerProject(VSCODE_E2E_PROJECT, 'Loja');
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

test('the status bar shows the levels of the account in use, and lists every account', async () => {
  const usage = window()
    .getByRole('status')
    .getByRole('button', { name: /^Consumo de / });
  await expect(usage).toHaveAccessibleName('Consumo de Conta desta máquina: 5 h 42% · semana 18%.');
  await usage.click();
  await expect(
    window().getByRole('option', {
      name: /^Conta desta máquina, 5 h 42% · semana 18% · em uso, Sessão de 5 h: 42% usada/,
    }),
  ).toBeVisible();
  await saveShot(window(), 'accounts');
  await window().keyboard.press('Escape');
});

test('a simulated session appears under Sessões, inside its project', async () => {
  await simulate(SESSION, 'start', 'work');
  await expect(sessions().getByRole('treeitem', { name: 'Loja. 1 sessão.' })).toBeVisible();
  await expect(
    sessions().getByRole('treeitem', { name: new RegExp(`^${FIRST_PROMPT}\\. Trabalhando\\.`) }),
  ).toBeVisible();
  await expect(needsYou().getByRole('treeitem')).toHaveCount(0);
  await saveShot(window(), 'session-working');
});

test('a question raises a notification whose action focuses the terminal of the session', async () => {
  await openTerminal(1);
  const second = await openTerminal(2);
  await window().keyboard.type('echo $$ > ../../terminal-2.pid && cd /tmp');
  await window().keyboard.press('Enter');
  await expect
    .poll(() => existsSync(SHELL_PID_FILE) && readFileSync(SHELL_PID_FILE, 'utf8'))
    .toMatch(/\d/);
  const shellPid = Number(readFileSync(SHELL_PID_FILE, 'utf8').trim());
  await window()
    .getByRole('list', { name: 'Terminal tabs' })
    .getByRole('listitem', { name: /^Terminal 1/ })
    .click();
  await expect(window().getByRole('textbox', { name: /^Terminal 1, / })).toBeVisible();
  await expect(second).toBeHidden();

  await simulate({ ...SESSION, pid: shellPid }, 'ask');
  await expect(
    needsYou().getByRole('treeitem', { name: new RegExp(`^Pergunta: ${escaped(QUESTION)}`) }),
  ).toBeVisible();
  await expect(statusItem()).toHaveAccessibleName('Crowd Control: 1 coisa espera por você.');
  const notice = noticeAbout(FIRST_PROMPT);
  await expect(notice).toBeVisible();
  await saveShot(window(), 'question');
  await notice.getByRole('button', { name: 'Ir para o terminal' }).click();
  await expect(second).toBeFocused();
  await saveShot(window(), 'terminal-focused');
});

test('a permission shows the exact command, and the answer clears it', async () => {
  await simulate(SESSION, 'answer', 'permission');
  await expect(
    needsYou().getByRole('treeitem', {
      name: `Permissão: ${PERMISSION_COMMAND}. Sessão ${FIRST_PROMPT}.`,
    }),
  ).toBeVisible();
  await saveShot(window(), 'permission');
  await simulate(SESSION, 'answer', 'finish');
  await expect(needsYou().getByRole('treeitem')).toHaveCount(0);
  await expect(
    sessions().getByRole('treeitem', { name: new RegExp(`^${FIRST_PROMPT}\\. Pronta\\.`) }),
  ).toBeVisible();
  await expect(statusItem()).toHaveAccessibleName('Crowd Control: Nada espera por você.');
});

test('when the session ends, both views are empty', async () => {
  await simulate(SESSION, 'end');
  await expect.poll(terminalSessionIds).toEqual([]);
  await expect(sessions().getByRole('treeitem')).toHaveCount(0);
  await expect(
    window().getByText('Nenhuma sessão aberta no terminal.', { exact: true }),
  ).toBeVisible();
  await expect(window().getByText('Nada espera por você.', { exact: true })).toBeVisible();
  await saveShot(window(), 'ended');
});

test('with the alerts off, a question raises no notification', async () => {
  await runCommand('Crowd Control: Ligar ou desligar os avisos');
  await expect(statusItem()).toHaveAccessibleName(
    'Crowd Control: Nada espera por você. Avisos desligados.',
  );
  const quiet = { ...SESSION, sessionId: 'sim-quiet', prompt: 'Sessão calada' };
  await simulate(quiet, 'start', 'work', 'ask');
  await expect(needsYou().getByRole('treeitem', { name: /Sessão Sessão calada\.$/ })).toBeVisible();
  await saveShot(window(), 'alerts-off');

  await runCommand('Crowd Control: Ligar ou desligar os avisos');
  await expect(statusItem()).toHaveAccessibleName('Crowd Control: 1 coisa espera por você.');
  const heard = { ...SESSION, sessionId: 'sim-heard', prompt: 'Sessão avisada' };
  await simulate(heard, 'start', 'work', 'ask');
  await expect(noticeAbout('Sessão avisada')).toBeVisible();
  await expect(noticeAbout('Sessão calada')).toHaveCount(0);
  await simulate(quiet, 'end');
  await simulate(heard, 'end');
  await expect(needsYou().getByRole('treeitem')).toHaveCount(0);
});

test('the bell on the needs-you view shows whether the alerts are on, and turns them off and on', async () => {
  const heading = window().getByRole('heading', { level: 3, name: 'Precisa de você' });
  await heading.hover();
  await expect(window().getByRole('button', { name: 'Ligar os avisos', exact: true })).toHaveCount(
    0,
  );
  await window().getByRole('button', { name: 'Desligar os avisos', exact: true }).click();
  await expect(statusItem()).toHaveAccessibleName(
    'Crowd Control: Nada espera por você. Avisos desligados.',
  );
  await heading.hover();
  await expect(
    window().getByRole('button', { name: 'Desligar os avisos', exact: true }),
  ).toHaveCount(0);
  await window().getByRole('button', { name: 'Ligar os avisos', exact: true }).click();
  await expect(statusItem()).toHaveAccessibleName('Crowd Control: Nada espera por você.');
});

test('a pending is dismissed and restored from Precisa de você', async () => {
  await checkPendings(projectId);
  const rejected = needsYou().getByRole('treeitem', { name: 'Card rejeitado: Tax field, SHOP-5' });
  await expect(rejected).toBeVisible();
  await expect(statusItem()).toHaveAccessibleName('Crowd Control: 5 coisas esperam por você.');
  await rejected.hover();
  await rejected.getByRole('button', { name: 'Dispensar' }).click();
  await expect(rejected).toHaveCount(0);
  await expect(statusItem()).toHaveAccessibleName('Crowd Control: 4 coisas esperam por você.');
  const group = needsYou().getByRole('treeitem', { name: 'Dispensadas. 1.' });
  await group.click();
  const dismissed = needsYou().getByRole('treeitem', {
    name: 'Card rejeitado: Tax field, SHOP-5. Loja. Dispensada.',
  });
  await expect(dismissed).toBeVisible();
  await saveShot(window(), 'dismissed');
  await dismissed.hover();
  await dismissed.getByRole('button', { name: 'Restaurar' }).click();
  await expect(rejected).toBeVisible();
  await expect(group).toHaveCount(0);
  await expect(statusItem()).toHaveAccessibleName('Crowd Control: 5 coisas esperam por você.');
});

test('with two windows open, only the window that holds the folder shows the notification', async () => {
  if (!editor) throw new Error('the editor did not open');
  const opened = editor.app.waitForEvent('window');
  await window().keyboard.press('Meta+Shift+N');
  const other = await opened;
  await expect(statusItem(other)).toHaveAccessibleName('Crowd Control: 5 coisas esperam por você.');

  const both = { ...SESSION, sessionId: 'sim-two-windows', prompt: 'Sessão das duas janelas' };
  await simulate(both, 'start', 'work', 'ask');
  await expect(noticeAbout('Sessão das duas janelas')).toHaveCount(1);
  await other.getByRole('tab', { name: 'Crowd Control' }).click();
  await expect(
    needsYou(other).getByRole('treeitem', { name: /Sessão Sessão das duas janelas\.$/ }),
  ).toBeVisible();
  await expect(noticeAbout('Sessão das duas janelas', other)).toHaveCount(0);
  await saveShot(window(), 'two-windows-first');
  await saveShot(other, 'two-windows-second');
  await simulate(both, 'end');
});
