import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Locator, type Page, test } from '@playwright/test';
import type { FakeClaudeRecord } from './fake-claude.ts';
import {
  ACCOUNTS_E2E_CLAUDE_HOME,
  ACCOUNTS_E2E_HOME,
  ACCOUNTS_E2E_PORT,
  ACCOUNTS_E2E_PROJECT,
  FAKE_CLAUDE_LOG,
  VSCODE_E2E_DIRECTORY,
  VSCODE_E2E_PROGRAMS,
} from './playwright.config.ts';
import {
  addSignedInAccount,
  orderAccounts,
  type SignedInAccount,
  useOf,
  workspaceOf,
} from './service.ts';
import { sendStep, type SimulatedSession, type Step } from './session-simulator.ts';
import {
  closeEditor,
  escaped,
  launchEditor,
  type LaunchedEditor,
  openTerminal,
  processesOfTheTestEditor,
  saveShot,
} from './vscode.ts';

const TARGET = { home: ACCOUNTS_E2E_HOME, port: ACCOUNTS_E2E_PORT };
const MACHINE = 'default';
const CLAUDE_PATH_FILE = join(VSCODE_E2E_DIRECTORY, 'claude-path.txt');

test.describe.configure({ mode: 'serial' });

let editor: LaunchedEditor | undefined;
let spare: SignedInAccount = { id: '', configDirectory: '' };
let sessionId = '';

function window(): Page {
  if (!editor) throw new Error('the editor did not open');
  return editor.window;
}

function records(): FakeClaudeRecord[] {
  if (!existsSync(FAKE_CLAUDE_LOG)) return [];
  return readFileSync(FAKE_CLAUDE_LOG, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as FakeClaudeRecord);
}

function latestStart(): FakeClaudeRecord {
  const start = records()
    .filter((entry) => entry.event === 'started' && entry.sessionId === sessionId)
    .at(-1);
  if (!start) throw new Error('the fake claude did not start');
  return start;
}

function stopsOf(pid: number): string[] {
  return records()
    .filter((entry) => entry.event === 'stopped' && entry.pid === pid)
    .map((entry) => entry.signal ?? '');
}

function startsAfter(pid: number): FakeClaudeRecord[] {
  const all = records();
  const from = all.findIndex((entry) => entry.event === 'started' && entry.pid === pid);
  return all.slice(from + 1).filter((entry) => entry.event === 'started');
}

function liveSession(): SimulatedSession {
  const start = latestStart();
  return {
    sessionId,
    cwd: ACCOUNTS_E2E_PROJECT,
    pid: start.pid,
    termProgram: 'vscode',
    ...(start.configDirectory ? { configDirectory: start.configDirectory } : {}),
  };
}

async function simulate(session: SimulatedSession, ...steps: Step[]): Promise<void> {
  for (const step of steps) await sendStep(TARGET, session, step);
}

function usageItem(): Locator {
  return window()
    .getByRole('status')
    .getByRole('button', { name: /^Consumo/ });
}

function sessionItem(): Locator {
  return window()
    .getByRole('tree', { name: 'Sessões' })
    .getByRole('treeitem', { name: new RegExp(`^${escaped('Sessão sem título')}\\.`) })
    .first();
}

async function accountOfSession(): Promise<string | null> {
  const session = (await workspaceOf(TARGET)).terminals[sessionId];
  return session?.accountId ?? null;
}

async function reopenedAfter(pid: number, configDirectory: string | null): Promise<void> {
  await expect.poll(() => stopsOf(pid)).toEqual(['SIGINT']);
  await expect.poll(() => startsAfter(pid).length).toBe(1);
  const [reopened] = startsAfter(pid);
  expect(reopened?.argv).toEqual(['--resume', sessionId]);
  expect(reopened?.configDirectory ?? null).toBe(configDirectory);
  await expect(
    window()
      .getByRole('tree', { name: 'Sessões' })
      .getByRole('treeitem', { name: /^Sessão sem título\. Pronta\./ }),
  ).toBeVisible();
}

test.beforeAll(async () => {
  spare = await addSignedInAccount('Reserva', TARGET);
  await orderAccounts([spare.id, MACHINE], TARGET);
  editor = await launchEditor({
    folder: ACCOUNTS_E2E_PROJECT,
    environment: { CROWD_CONTROL_HOME: ACCOUNTS_E2E_HOME },
  });
  await window().getByRole('tab', { name: 'Crowd Control' }).click();
});

test.afterAll(async () => {
  for (const entry of records().filter((each) => each.event === 'started')) {
    try {
      process.kill(entry.pid, 'SIGINT');
    } catch {
      continue;
    }
  }
  await closeEditor(editor);
  editor = undefined;
  await expect.poll(processesOfTheTestEditor).toEqual([]);
});

test('the folders of the window become projects of the service', async () => {
  await expect
    .poll(async () => Object.values((await workspaceOf(TARGET)).projects).map((each) => each.path))
    .toContain(ACCOUNTS_E2E_PROJECT);
  await expect(usageItem()).toHaveAccessibleName('Consumo de Reserva: 5 h 7% · semana 18%.');
});

test('a new terminal is born with the folder of the account in use', async () => {
  await openTerminal(window(), 1);
  await window().keyboard.type('command -v claude > ../../claude-path.txt');
  await window().keyboard.press('Enter');
  await expect
    .poll(() => existsSync(CLAUDE_PATH_FILE) && readFileSync(CLAUDE_PATH_FILE, 'utf8').trim())
    .toBe(join(VSCODE_E2E_PROGRAMS, 'claude'));
  await window().keyboard.type('claude');
  await window().keyboard.press('Enter');
  await expect.poll(() => records().filter((entry) => entry.event === 'started').length).toBe(1);
  const [start] = records();
  sessionId = start?.sessionId ?? '';
  expect(start?.configDirectory).toBe(spare.configDirectory);
  await expect(sessionItem()).toBeVisible();
  await expect.poll(accountOfSession).toBe(spare.id);
  await saveShot(window(), 'accounts-terminal');
});

test('crossing the threshold while it works waits for the turn, then reopens in the other account', async () => {
  const before = liveSession();
  await simulate(before, 'work');
  await useOf(spare.configDirectory, spare.id, { five_hour: 0.95 }, TARGET);
  await expect(usageItem()).toHaveAccessibleName(
    'Consumo de Conta desta máquina: 5 h 42% · semana 18%.',
  );
  await expect(
    window()
      .getByRole('tree', { name: 'Sessões' })
      .getByRole('treeitem', { name: /troca para Conta desta máquina no fim do turno\.$/ }),
  ).toBeVisible();
  expect(stopsOf(before.pid ?? 0)).toEqual([]);
  await expect(
    window().getByRole('textbox', { name: /^Terminal 1 environment is stale/ }),
  ).toHaveCount(1);
  await saveShot(window(), 'accounts-waits-for-the-turn');

  await simulate(before, 'finish');
  await reopenedAfter(before.pid ?? 0, null);
  await expect.poll(accountOfSession).toBe(MACHINE);
  const change = (await workspaceOf(TARGET)).terminals[sessionId]?.accountChange;
  expect(change).toMatchObject({
    fromAccountId: spare.id,
    toAccountId: MACHINE,
    reason: 'session_near_limit',
  });
  await saveShot(window(), 'accounts-reopened');
});

test('with an agent running in the background, it waits for the agent', async () => {
  await useOf(spare.configDirectory, spare.id, { five_hour: 0.07 }, TARGET);
  const before = liveSession();
  await simulate(before, 'work', 'agent_start', 'finish_busy');
  await useOf(ACCOUNTS_E2E_CLAUDE_HOME, MACHINE, { five_hour: 0.95 }, TARGET);
  await expect(
    window()
      .getByRole('tree', { name: 'Sessões' })
      .getByRole('treeitem', { name: /1 subagente\. troca para Reserva no fim do turno\.$/ }),
  ).toBeVisible();
  expect(stopsOf(before.pid ?? 0)).toEqual([]);
  await saveShot(window(), 'accounts-waits-for-the-agent');

  await simulate(before, 'agent_stop');
  await reopenedAfter(before.pid ?? 0, spare.configDirectory);
  await expect.poll(accountOfSession).toBe(spare.id);
});

test('a turn stopped at the limit reopens and is told to continue', async () => {
  await useOf(ACCOUNTS_E2E_CLAUDE_HOME, MACHINE, {}, TARGET);
  const before = liveSession();
  await simulate(before, 'work');
  await useOf(spare.configDirectory, spare.id, { five_hour: 1 }, TARGET);
  await expect(
    window()
      .getByRole('tree', { name: 'Sessões' })
      .getByRole('treeitem', { name: /troca para Conta desta máquina no fim do turno\.$/ }),
  ).toBeVisible();
  await simulate(before, 'fail');
  await reopenedAfter(before.pid ?? 0, null);
  await expect
    .poll(() =>
      records()
        .filter((entry) => entry.event === 'input')
        .map((entry) => entry.text),
    )
    .toEqual(['A conta anterior chegou ao limite. Continue de onde parou.']);
  const change = (await workspaceOf(TARGET)).terminals[sessionId]?.accountChange;
  expect(change?.reason).toBe('limit_reached');
});

test('a session outside VS Code is never touched and gets the command, once', async () => {
  const outside: SimulatedSession = {
    sessionId: 'outside-1',
    cwd: ACCOUNTS_E2E_PROJECT,
    termProgram: 'iTerm.app',
    configDirectory: spare.configDirectory,
  };
  const startsBefore = records().filter((entry) => entry.event === 'started').length;
  await simulate(outside, 'start');
  const notice = window().getByRole('dialog', {
    name: /^Info: caixa: Sessão sem título precisa passar para a conta Conta desta máquina\. Ela roda fora do VS Code/,
  });
  await expect(notice).toBeVisible();
  await expect(notice.getByRole('button', { name: 'Copiar comando' })).toBeVisible();
  await expect(
    window()
      .getByRole('tree', { name: 'Sessões' })
      .getByRole('treeitem', { name: 'caixa. 2 sessões.' }),
  ).toBeVisible();
  await saveShot(window(), 'accounts-outside');
  await simulate(outside, 'work');
  await expect
    .poll(async () => (await workspaceOf(TARGET)).terminals['outside-1']?.state)
    .toBe('working');
  await expect(notice).toHaveCount(1);
  expect(records().filter((entry) => entry.event === 'started')).toHaveLength(startsBefore);
  await simulate(outside, 'end');
});

test('every account at its limit shows one notification and the status bar says so', async () => {
  await useOf(ACCOUNTS_E2E_CLAUDE_HOME, MACHINE, { five_hour: 1 }, TARGET);
  const notice = window().getByRole('dialog', {
    name: /^Warning: Todas as contas estão no limite\. A primeira volta às (?:\d\d\/\d\d )?\d\d:\d\d\./,
  });
  await expect(notice).toBeVisible();
  await expect(usageItem()).toHaveAccessibleName('Consumo: Todas as contas no limite.');
  await useOf(ACCOUNTS_E2E_CLAUDE_HOME, MACHINE, { five_hour: 1, seven_day: 0.5 }, TARGET);
  await expect
    .poll(async () => (await workspaceOf(TARGET)).limits[MACHINE]?.seven_day?.utilization)
    .toBe(0.5);
  await expect(notice).toHaveCount(1);
  await saveShot(window(), 'accounts-every-limit');
});
