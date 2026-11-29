import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AssistantCommand } from '@crowd-control/protocol';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { mute, simulate } from './assistant-simulator.ts';
import type { FakeClaudeRecord } from './fake-claude.ts';
import {
  DICTATION_PROJECT,
  FAKE_CLAUDE_LOG,
  VSCODE_E2E_HOME,
  VSCODE_E2E_PORT,
} from './playwright.config.ts';
import { terminalSessionIds, workspaceOf } from './service.ts';
import {
  closeEditor,
  crowdControlStatus,
  launchEditor,
  type LaunchedEditor,
  openTerminal,
  processesOfTheTestEditor,
  saveShot,
} from './vscode.ts';

const TARGET = { home: VSCODE_E2E_HOME, port: VSCODE_E2E_PORT };
const SPOKEN = 'corrige o total do carrinho';
const NEW_SESSION_FOLDER = join(DICTATION_PROJECT, 'api');

let editor: LaunchedEditor | undefined;
let fakePid = 0;
const startedHere: number[] = [];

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
  return ofTheSession('typed').at(-1)?.text ?? '';
}

function session(): Locator {
  return window()
    .getByRole('tree', { name: 'Sessões' })
    .getByRole('treeitem', { name: /^Sessão sem título\./ })
    .first();
}

function recordingStatus(): Locator {
  return window()
    .getByRole('status')
    .getByRole('button', { name: /^Gravando para a sessão Sessão sem título, em mesa\./ });
}

async function sessionAction(name: string): Promise<void> {
  await session().click();
  await session().getByRole('button', { name, exact: true }).click();
}

async function dictatingFor(): Promise<string | null> {
  const workspace = (await workspaceOf(TARGET)) as unknown as {
    assistant?: { status: { dictatingFor: string | null } };
  };
  return workspace.assistant?.status.dictatingFor ?? null;
}

async function command(issued: AssistantCommand): Promise<void> {
  await simulate(TARGET, { kind: 'command', command: issued });
}

test.beforeAll(async () => {
  mkdirSync(NEW_SESSION_FOLDER, { recursive: true });
  await mute(TARGET, true);
  await mute(TARGET, false);
  editor = await launchEditor({
    folder: DICTATION_PROJECT,
    environment: { CROWD_CONTROL_HOME: VSCODE_E2E_HOME },
  });
  await expect(crowdControlStatus(window())).toBeVisible();
});

test.afterAll(async () => {
  for (const pid of [fakePid, ...startedHere]) {
    if (pid === 0) continue;
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      continue;
    }
    await expect.poll(terminalSessionIds).not.toContain(`fake-${String(pid)}`);
  }
  await closeEditor(editor);
  editor = undefined;
  await expect.poll(processesOfTheTestEditor).toEqual([]);
});

test('a claude session in a VS Code terminal gets the microphone under Sessões', async () => {
  const earlier = records().length;
  const started = () =>
    records()
      .slice(earlier)
      .find((entry) => entry.event === 'started')?.pid ?? 0;
  await openTerminal(window(), 1);
  await window().keyboard.type('claude');
  await window().keyboard.press('Enter');
  await expect.poll(started).toBeGreaterThan(0);
  fakePid = started();
  await window().getByRole('tab', { name: 'Crowd Control' }).click();
  await expect(session()).toBeVisible();
  await session().click();
  await expect(
    session().getByRole('button', { name: 'Falar com esta sessão', exact: true }),
  ).toBeVisible();
});

test('the microphone on the session focuses its terminal, and the phrase lands there without Enter', async () => {
  await openTerminal(window(), 2);
  await sessionAction('Falar com esta sessão');
  await expect(window().getByRole('textbox', { name: /^Terminal 1, / })).toBeFocused();
  await expect(recordingStatus()).toBeVisible();
  await expect.poll(dictatingFor).toBe(`fake-${String(fakePid)}`);
  await saveShot(window(), 'dictation-recording');
  expect(await simulate(TARGET, { kind: 'say', text: SPOKEN, durationMs: 200 })).toBe(true);
  await expect.poll(typedText).toContain(SPOKEN);
  await expect(recordingStatus()).toHaveCount(0);
  expect(ofTheSession('input')).toEqual([]);
  await saveShot(window(), 'dictation-typed');
});

test('the keys toggle the dictation in the focused terminal, and the status bar item stops it', async () => {
  const terminal = window().getByRole('textbox', { name: /^Terminal 1, / });
  await terminal.focus();
  await window().keyboard.press('Alt+Meta+V');
  await expect(recordingStatus()).toBeVisible();
  await recordingStatus().click();
  await expect(recordingStatus()).toHaveCount(0);
  await terminal.focus();
  await window().keyboard.press('Alt+Meta+V');
  await expect(recordingStatus()).toBeVisible();
  await window().keyboard.press('Alt+Meta+V');
  await expect(recordingStatus()).toHaveCount(0);
  expect(await dictatingFor()).toBeNull();
  expect(ofTheSession('input')).toEqual([]);
});

test('a request the assistant sends to the session is pasted into its terminal and sent', async () => {
  await command({
    kind: 'type_into_session',
    sessionId: `fake-${String(fakePid)}`,
    text: 'roda os testes',
  });
  await expect
    .poll(() => ofTheSession('input').map((entry) => entry.text ?? ''))
    .toContainEqual(expect.stringContaining('roda os testes'));
});

test('focusing the terminal of a session brings it to the front', async () => {
  await openTerminal(window(), 3);
  await command({ kind: 'focus_terminal', sessionId: `fake-${String(fakePid)}` });
  await expect(window().getByRole('textbox', { name: /^Terminal 1, / })).toBeFocused();
});

test('a session the assistant opens is born in exactly the folder asked, with the request and the account', async () => {
  const workspace = await workspaceOf(TARGET);
  const project = Object.values(workspace.projects).find((each) => each.path === DICTATION_PROJECT);
  if (project === undefined) throw new Error('the folder of the window is not a project');
  const earlier = records().length;
  await command({
    kind: 'open_session',
    projectId: project.id,
    directory: NEW_SESSION_FOLDER,
    request: 'corrige o frete',
    accountId: 'default',
  });
  await expect
    .poll(() =>
      records()
        .slice(earlier)
        .find((entry) => entry.event === 'started'),
    )
    .toMatchObject({
      directory: NEW_SESSION_FOLDER,
      argv: ['--', 'corrige o frete'],
      configDirectory: null,
    });
  const born = records()
    .slice(earlier)
    .find((entry) => entry.event === 'started');
  startedHere.push(born?.pid ?? 0);
  await expect
    .poll(async () => (await workspaceOf(TARGET)).terminals[`fake-${String(born?.pid)}`]?.projectId)
    .toBe(project.id);
  await expect(
    window()
      .getByRole('tree', { name: 'Sessões' })
      .getByRole('treeitem', { name: /^mesa\b/ }),
  ).toBeVisible();
  await saveShot(window(), 'assistant-opened-session');
});
