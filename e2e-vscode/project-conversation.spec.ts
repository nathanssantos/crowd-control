import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import {
  type AssistantConversations,
  type AssistantSnapshot,
  DEFAULT_ASSISTANT_SETTINGS,
  LOOPBACK_HOST,
  SESSION_COOKIE,
  TOKEN_FILE,
} from '@crowd-control/protocol';
import { assistantOf, changeAssistant, simulate, talk } from './assistant-simulator.ts';
import { fakeAnswerTo, SLOW_WORD } from './fake-claude-answers.ts';
import type { FakeClaudeRecord } from './fake-claude.ts';
import {
  FAKE_CLAUDE_LOG,
  PROJECT_CONVERSATION_HOME,
  PROJECT_CONVERSATION_OTHER_PROJECT,
  PROJECT_CONVERSATION_PORT,
  PROJECT_CONVERSATION_PROJECT,
} from './playwright.config.ts';
import {
  closeEditor,
  launchEditor,
  type LaunchedEditor,
  openTerminal,
  processesOfTheTestEditor,
  runCommand,
} from './vscode.ts';

const TARGET = { home: PROJECT_CONVERSATION_HOME, port: PROJECT_CONVERSATION_PORT };
const CONVERSATION_ROUTE = '/api/assistant/conversation';
const SPOKEN = 'roda os testes da vitrine';
const TYPED = 'e o deploy?';
const ANSWER_SPOKEN_MS = 1000 * 30; // 30 s
const PREVIEW_DELAY_MS = DEFAULT_ASSISTANT_SETTINGS.projectRequestDelayMs;
const PREVIEW_MARGIN_MS = 1000;
const PARENT_SESSION = {
  CLAUDECODE: '1',
  CLAUDE_CODE_SESSION_ID: 'parent-session',
  CLAUDE_PID: '4242',
};

test.describe.configure({ mode: 'serial' });

let editor: LaunchedEditor | undefined;
let fakePid = 0;
let runningSessionId = '';

function window(): Page {
  if (!editor) throw new Error('the editor did not open');
  return editor.window;
}

async function call(method: string, body?: unknown): Promise<AssistantConversations> {
  const origin = `http://${LOOPBACK_HOST}:${String(TARGET.port)}`;
  const token = readFileSync(join(TARGET.home, TOKEN_FILE), 'utf8').trim();
  const response = await fetch(`${origin}${CONVERSATION_ROUTE}`, {
    method,
    headers: {
      cookie: `${SESSION_COOKIE}=${token}`,
      origin,
      'content-type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok)
    throw new Error(`${method} answered ${String(response.status)}: ${await response.text()}`);
  return (await response.json()) as AssistantConversations;
}

function records(): FakeClaudeRecord[] {
  if (!existsSync(FAKE_CLAUDE_LOG)) return [];
  return readFileSync(FAKE_CLAUDE_LOG, 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as FakeClaudeRecord);
}

function ofTheConversation(event: FakeClaudeRecord['event']): FakeClaudeRecord[] {
  return records().filter((entry) => entry.pid === fakePid && entry.event === event);
}

async function captions(): Promise<AssistantSnapshot['view']['captions']> {
  return (await assistantOf(TARGET)).view.captions;
}

async function spokenAnswerTo(prompt: string): Promise<number> {
  const answer = (await captions()).find(
    (caption) =>
      caption.role === 'assistant' &&
      caption.text.includes(fakeAnswerTo(prompt).split('.')[0] ?? ''),
  );
  return answer?.voiced ?? -1;
}

async function callOpen(): Promise<void> {
  if ((await assistantOf(TARGET)).view.status.conversation !== 'open') await talk(TARGET, 'tap');
  await expect.poll(async () => (await assistantOf(TARGET)).view.status.conversation).toBe('open');
}

async function cancelaWhileItWorks(slow: string): Promise<void> {
  await callOpen();
  await simulate(TARGET, { kind: 'say', text: slow });
  await expect.poll(() => ofTheConversation('prompted').map((entry) => entry.text)).toContain(slow);
  await callOpen();
  await simulate(TARGET, { kind: 'say', text: 'cancela' });
  await expect
    .poll(() => ofTheConversation('answered').map((entry) => entry.text), {
      timeout: ANSWER_SPOKEN_MS,
    })
    .toContain(fakeAnswerTo(slow));
  expect(ofTheConversation('interrupted')).toHaveLength(0);
}

test.beforeAll(async () => {
  editor = await launchEditor({
    folder: PROJECT_CONVERSATION_PROJECT,
    environment: { CROWD_CONTROL_HOME: PROJECT_CONVERSATION_HOME, ...PARENT_SESSION },
  });
});

test.afterAll(async () => {
  await closeEditor(editor);
  editor = undefined;
  await expect.poll(processesOfTheTestEditor).toEqual([]);
});

test('a new project conversation opens as Claude Code in the folder, in a terminal of this window', async () => {
  await expect
    .poll(async () => (await call('GET')).project?.folder)
    .toBe(PROJECT_CONVERSATION_PROJECT);
  const chosen = await call('POST', { project: { sessionId: null } });
  expect(chosen.opened?.inVsCode).toBe(true);
  await expect
    .poll(() =>
      records().find(
        (entry) =>
          entry.event === 'started' &&
          entry.directory === PROJECT_CONVERSATION_PROJECT &&
          (entry.argv ?? []).includes('--settings'),
      ),
    )
    .toBeTruthy();
  const started = records().findLast(
    (entry) => entry.event === 'started' && entry.directory === PROJECT_CONVERSATION_PROJECT,
  );
  fakePid = started?.pid ?? 0;
  expect(started?.claudeVariables).toBeDefined();
  for (const inherited of Object.keys(PARENT_SESSION)) {
    expect(started?.claudeVariables).not.toContain(inherited);
  }
  expect(started?.argv).toContain('--append-system-prompt');
  expect(started?.argv).not.toContain('--mcp-config');
  await expect(window().getByRole('textbox', { name: /Crowd Control/ })).toBeVisible();
  await expect
    .poll(async () => (await assistantOf(TARGET)).view.status.projectConversation?.origin)
    .toBe('opened');
});

test('a spoken request appears typed in the terminal, and the answer is captioned and spoken', async () => {
  await callOpen();
  await simulate(TARGET, { kind: 'say', text: SPOKEN });
  await expect.poll(() => ofTheConversation('input').map((entry) => entry.text)).toContain(SPOKEN);
  await expect.poll(() => spokenAnswerTo(SPOKEN), { timeout: ANSWER_SPOKEN_MS }).toBeGreaterThan(0);
});

test('a spoken request waits on the screen: silence sends it, "não" drops it, a correction replaces it', async () => {
  const typedIn = () => ofTheConversation('input').map((entry) => entry.text);
  const pending = async () => (await assistantOf(TARGET)).view.status.pendingRequest;
  const personLine = async (text: string) =>
    (await captions()).find((caption) => caption.role === 'person' && caption.text === text);
  const quiet = async () =>
    expect
      .poll(async () => (await assistantOf(TARGET)).view.status.state, {
        timeout: ANSWER_SPOKEN_MS,
      })
      .not.toMatch(/thinking|speaking/u);

  const sent = 'abre o README da vitrine';
  await quiet();
  await callOpen();
  await simulate(TARGET, { kind: 'say', text: sent });
  await expect.poll(async () => (await pending())?.text).toBe(sent);
  expect(typedIn()).not.toContain(sent);
  expect(await personLine(sent)).toBeUndefined();
  await expect.poll(typedIn).toContain(sent);
  expect(await pending()).toBeNull();
  expect(await personLine(sent)).toMatchObject({ outcome: 'done' });

  const dropped = 'apaga a pasta de build';
  await quiet();
  await callOpen();
  await simulate(TARGET, { kind: 'say', text: dropped });
  await expect.poll(async () => (await pending())?.text).toBe(dropped);
  await simulate(TARGET, { kind: 'say', text: 'não' });
  await expect.poll(pending).toBeNull();
  expect(await personLine(dropped)).toMatchObject({ outcome: 'canceled' });

  const first = 'roda o lint';
  const corrected = 'roda o lint da vitrine';
  await callOpen();
  await simulate(TARGET, { kind: 'say', text: first });
  await expect.poll(async () => (await pending())?.text).toBe(first);
  await simulate(TARGET, { kind: 'say', text: corrected });
  await expect.poll(async () => (await pending())?.text).toBe(corrected);
  await expect.poll(typedIn).toContain(corrected);
  expect(typedIn()).not.toContain(first);
  expect(typedIn()).not.toContain(dropped);
  await quiet();
});

test('a prompt typed in the terminal is captioned and spoken', async () => {
  const terminal = window().getByRole('textbox', { name: /Crowd Control/ });
  await terminal.click();
  await window().keyboard.type(TYPED);
  await window().keyboard.press('Enter');
  await expect.poll(() => ofTheConversation('input').map((entry) => entry.text)).toContain(TYPED);
  await expect
    .poll(async () =>
      (await captions()).some((caption) => caption.role === 'person' && caption.text === TYPED),
    )
    .toBe(true);
  await expect.poll(() => spokenAnswerTo(TYPED), { timeout: ANSWER_SPOKEN_MS }).toBeGreaterThan(0);
});

test('with review before sending, a spoken request waits in the input box, with no preview, until the person sends it', async () => {
  const draft = 'revisa o checkout da vitrine';
  const leftInTheBox = () => ofTheConversation('typed').map((entry) => entry.text);
  const submittedLines = () => ofTheConversation('input').map((entry) => entry.text);
  const status = async () => (await assistantOf(TARGET)).view.status;
  await expect
    .poll(async () => (await status()).state, { timeout: ANSWER_SPOKEN_MS })
    .not.toMatch(/thinking|speaking/u);
  await changeAssistant(TARGET, { reviewBeforeSending: true });
  try {
    await callOpen();
    await simulate(TARGET, { kind: 'say', text: draft });
    await expect.poll(leftInTheBox).toContain(draft);
    expect(await status()).toMatchObject({ pendingRequest: null });
    await window().waitForTimeout(PREVIEW_DELAY_MS + PREVIEW_MARGIN_MS);
    expect(submittedLines()).not.toContain(draft);
    expect(await status()).toMatchObject({
      pendingRequest: null,
      state: expect.not.stringMatching(/thinking|speaking/u),
    });
    await window()
      .getByRole('textbox', { name: /Crowd Control/ })
      .click();
    await window().keyboard.press('Enter');
    await expect.poll(submittedLines).toContain(draft);
    await expect
      .poll(async () =>
        (await captions()).some((caption) => caption.role === 'person' && caption.text === draft),
      )
      .toBe(true);
    await expect
      .poll(() => spokenAnswerTo(draft), { timeout: ANSWER_SPOKEN_MS })
      .toBeGreaterThan(0);
  } finally {
    await changeAssistant(TARGET, { reviewBeforeSending: false });
  }
});

test('"cancela" said while Claude Code works sends no Escape: the answer arrives, and the word waits to be typed after it', async () => {
  const slow = `abre o painel ${SLOW_WORD}`;
  await cancelaWhileItWorks(slow);
  await expect
    .poll(() => ofTheConversation('input').map((entry) => entry.text), {
      timeout: ANSWER_SPOKEN_MS,
    })
    .toContain('cancela');
});

test('a session already running in a terminal of this window is listed, followed as it runs and typed into', async () => {
  const before = new Set(records().map((entry) => entry.pid));
  await openTerminal(window(), 2);
  await window().keyboard.type('FAKE_CLAUDE_ANSWERS=1 claude');
  await window().keyboard.press('Enter');
  await expect
    .poll(() =>
      records().find(
        (entry) =>
          entry.event === 'started' &&
          !before.has(entry.pid) &&
          entry.directory === PROJECT_CONVERSATION_PROJECT,
      ),
    )
    .toBeTruthy();
  const running = records().find((entry) => entry.event === 'started' && !before.has(entry.pid));
  fakePid = running?.pid ?? 0;
  const sessionId = running?.sessionId ?? '';
  runningSessionId = sessionId;
  await expect
    .poll(
      async () =>
        (await call('GET')).project?.sessions.find((each) => each.sessionId === sessionId)?.place,
    )
    .toBe('vscode');
  const chosen = await call('POST', { project: { sessionId } });
  expect(chosen.opened).toBeNull();
  expect(chosen.project?.attached).toMatchObject({ origin: 'running', canType: true, sessionId });
  const request = 'mostra o diff da vitrine';
  await callOpen();
  await simulate(TARGET, { kind: 'say', text: request });
  await expect.poll(() => ofTheConversation('input').map((entry) => entry.text)).toContain(request);
  await expect
    .poll(() => spokenAnswerTo(request), { timeout: ANSWER_SPOKEN_MS })
    .toBeGreaterThan(0);
});

test('"cancela" said while the running session works sends it no Escape, and the word waits for its answer', async () => {
  const slow = `refaz o build ${SLOW_WORD}`;
  await cancelaWhileItWorks(slow);
});

test('the Sessions view attaches the voice to a session of this window through the assistant', async () => {
  await call('POST', { sessionId: null });
  await expect.poll(async () => (await call('GET')).project?.attached ?? null).toBeNull();
  await window().getByRole('tab', { name: 'Crowd Control' }).click();
  const session = window()
    .getByRole('tree', { name: 'Sessões' })
    .getByRole('treeitem', { name: /^mostra o diff da vitrine\./ });
  await expect(session).toBeVisible();
  await session.click();
  await session.getByRole('button', { name: 'Falar com esta sessão pelo assistente' }).click();
  await expect
    .poll(async () => (await call('GET')).project?.attached?.sessionId ?? null)
    .toBe(runningSessionId);
  await expect(
    window().getByRole('button', {
      name: /Conversa ligada: mostra o diff da vitrine\. Abrir a cara\.$/,
    }),
  ).toBeVisible();
});

test('focusing a terminal of this window that runs a session of another project makes that project the front, with that session attached', async () => {
  const before = new Set(records().map((entry) => entry.pid));
  await openTerminal(window(), 3);
  await window().keyboard.type(
    `cd '${PROJECT_CONVERSATION_OTHER_PROJECT}' && FAKE_CLAUDE_ANSWERS=1 claude`,
  );
  await window().keyboard.press('Enter');
  await expect
    .poll(() =>
      records().find(
        (entry) =>
          entry.event === 'started' &&
          !before.has(entry.pid) &&
          entry.directory === PROJECT_CONVERSATION_OTHER_PROJECT,
      ),
    )
    .toBeTruthy();
  const otherSessionId =
    records().find((entry) => entry.event === 'started' && !before.has(entry.pid))?.sessionId ?? '';
  const front = async () => {
    const { view } = await assistantOf(TARGET);
    return {
      folder: view.front,
      attached: view.status.projectConversation?.sessionId ?? null,
    };
  };
  await expect
    .poll(front)
    .toEqual({ folder: PROJECT_CONVERSATION_OTHER_PROJECT, attached: otherSessionId });
  await runCommand(window(), 'Terminal: Focus Previous Terminal Group');
  await expect(window().getByRole('textbox', { name: /^Terminal 2, / })).toBeFocused();
  await expect
    .poll(front)
    .toEqual({ folder: PROJECT_CONVERSATION_PROJECT, attached: runningSessionId });
  expect(
    (await assistantOf(TARGET)).view.windows[PROJECT_CONVERSATION_OTHER_PROJECT]?.status,
  ).toMatchObject({ microphoneOpen: false, projectConversation: { sessionId: otherSessionId } });
});

test('with the native window, the button shows and hides it while the front is a terminal of a project first seen after the window came', async () => {
  const later = join(dirname(PROJECT_CONVERSATION_OTHER_PROJECT), 'deposito');
  mkdirSync(later, { recursive: true });
  await simulate(TARGET, { kind: 'helper', installed: true });
  await openTerminal(window(), 4);
  await window().keyboard.type(`cd '${later}' && FAKE_CLAUDE_ANSWERS=1 claude`);
  await window().keyboard.press('Enter');
  await expect.poll(async () => (await assistantOf(TARGET)).view.front).toBe(later);
  const nativeWindow = async () => (await assistantOf(TARGET)).view.status.window;
  const button = window().getByRole('button', { name: /Abrir a cara\.$/ });
  await button.click();
  await expect.poll(nativeWindow).toMatchObject({ available: true, visible: true });
  await button.click();
  await expect.poll(nativeWindow).toMatchObject({ available: true, visible: false });
  await simulate(TARGET, { kind: 'helper', installed: false });
});
