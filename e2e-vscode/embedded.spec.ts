import { existsSync, readFileSync } from 'node:fs';
import { expect, type Frame, type FrameLocator, type Page, test } from '@playwright/test';
import type { FakeClaudeRecord } from './fake-claude.ts';
import {
  ACCOUNTS_E2E_HOME,
  ACCOUNTS_E2E_PORT,
  EMBEDDED_E2E_LEDGER,
  EMBEDDED_E2E_PROJECT,
  FAKE_CLAUDE_LOG,
} from './playwright.config.ts';
import { addAccount, type SignedInAccount, terminalOpenings } from './service.ts';
import {
  changeUserSetting,
  closeEditor,
  launchEditor,
  type LaunchedEditor,
  processesOfTheTestEditor,
  runCommand,
  saveShot,
} from './vscode.ts';

const TARGET = { home: ACCOUNTS_E2E_HOME, port: ACCOUNTS_E2E_PORT };

test.describe.configure({ mode: 'serial' });

let editor: LaunchedEditor | undefined;
let unsigned: SignedInAccount = { id: '', configDirectory: '' };
const frameEvents: string[] = [];
const FRAME_URL_SHOWN = 160;
const STATE_READ_MS = 1000 * 5; // 5 s

function recordFrames(page: Page): void {
  const note = (what: string) => (frame: Frame) => {
    frameEvents.push(
      `${new Date().toISOString()} ${what} ${frame.name()} ${frame.url().slice(0, FRAME_URL_SHOWN)}`,
    );
  };
  page.on('frameattached', note('attached'));
  page.on('framenavigated', note('navigated'));
  page.on('framedetached', note('detached'));
}

function window(): Page {
  if (!editor) throw new Error('the editor did not open');
  return editor.window;
}

function embedded(): FrameLocator {
  return window()
    .frameLocator('iframe.webview.ready:not([src*="purpose=webviewView"])')
    .frameLocator('iframe#active-frame')
    .frameLocator('iframe#screen');
}

function loginRecords(): FakeClaudeRecord[] {
  if (!existsSync(FAKE_CLAUDE_LOG)) return [];
  return readFileSync(FAKE_CLAUDE_LOG, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as FakeClaudeRecord)
    .filter(
      (entry) => entry.event === 'started' && entry.configDirectory === unsigned.configDirectory,
    );
}

test.beforeAll(async () => {
  unsigned = await addAccount('Sem login', TARGET);
  editor = await launchEditor({
    folder: EMBEDDED_E2E_PROJECT,
    environment: { CROWD_CONTROL_HOME: ACCOUNTS_E2E_HOME },
  });
  recordFrames(window());
  await window().getByRole('tab', { name: 'Crowd Control' }).click();
});

test.afterEach(async ({ browserName: _browserName }, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus || !editor) return;
  const page = await embedded()
    .locator('html')
    .evaluate(
      () => ({
        url: location.href,
        loadedAt: new Date(performance.timeOrigin).toISOString(),
        navigations: performance
          .getEntriesByType('navigation')
          .map((entry) => (entry as PerformanceNavigationTiming).type),
        openMenus: Array.from(document.querySelectorAll('[role="menu"]'), (menu) => ({
          state: menu.getAttribute('data-state'),
          items: menu.querySelectorAll('[role^="menuitem"]').length,
        })),
        modeButton: document.querySelector('button[aria-haspopup="menu"]')?.outerHTML ?? null,
        focused: document.activeElement?.outerHTML.slice(0, 300) ?? null,
      }),
      undefined,
      { timeout: STATE_READ_MS },
    )
    .catch((error: unknown) => ({ unreadable: String(error) }));
  await testInfo.attach('navegacoes-dos-frames', {
    body: frameEvents.join('\n'),
    contentType: 'text/plain',
  });
  await testInfo.attach('estado-da-pagina-e-do-menu', {
    body: JSON.stringify(page, null, 2),
    contentType: 'application/json',
  });
});

test.afterAll(async () => {
  for (const entry of loginRecords()) {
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

test('the Loops view lists the loop of the project with its open question', async () => {
  const loops = window().getByRole('tree', { name: 'Loops' });
  await expect(
    loops.getByRole('treeitem', {
      name: 'Supplier form. Espera você. modo performance. 1 pergunta.',
    }),
  ).toBeVisible();
  await expect(
    loops.getByRole('treeitem', { name: 'Pergunta: Which centre? Trava o loop.' }),
  ).toBeVisible();
  await saveShot(window(), 'embedded-loops-view');
});

test('clicking the loop opens its page embedded, with the graph', async () => {
  await window()
    .getByRole('tree', { name: 'Loops' })
    .getByRole('treeitem', { name: /^Supplier form\./ })
    .click();
  await expect(embedded().getByRole('heading', { level: 1, name: 'Supplier form' })).toBeVisible();
  await expect(embedded().getByRole('button', { name: '1 · Survey, concluído' })).toBeVisible();
  await expect(embedded().getByRole('button', { name: '5 · Orphan, bloqueado' })).toBeVisible();
  await expect(embedded().locator('html')).toHaveAttribute('data-theme', 'dark');
  await saveShot(window(), 'embedded-loop-dark');
});

test('changing the mode, resuming and pausing from the embedded page change the ledger', async () => {
  await embedded().getByRole('button', { name: 'Modo · performance' }).click();
  await embedded()
    .getByRole('menuitemradio', { name: /econômico/ })
    .click();
  await expect(embedded().getByRole('button', { name: 'Modo · econômico' })).toBeVisible();
  expect(readFileSync(EMBEDDED_E2E_LEDGER, 'utf8')).toMatch(/^mode:\s+economic$/m);

  await embedded().getByRole('button', { name: 'Retomar o loop' }).click();
  await embedded()
    .getByRole('dialog', { name: 'Retomar o loop' })
    .getByRole('button', { name: 'Só retomar' })
    .click();
  await expect(embedded().getByRole('button', { name: 'Pausar o loop' })).toBeVisible();
  expect(readFileSync(EMBEDDED_E2E_LEDGER, 'utf8')).toMatch(/^status:\s+RUNNING/m);

  await embedded().getByRole('button', { name: 'Pausar o loop' }).click();
  const pausing = embedded().getByRole('dialog', { name: 'Pausar o loop' });
  await pausing
    .getByRole('textbox', { name: 'O que o loop espera?' })
    .fill('Qual centro de custo?');
  await pausing.getByRole('button', { name: 'Pausar o loop' }).click();
  await expect(embedded().getByRole('region', { name: 'Perguntas abertas' })).toContainText(
    'Qual centro de custo?',
  );
  const ledger = readFileSync(EMBEDDED_E2E_LEDGER, 'utf8');
  expect(ledger).toMatch(/^status:\s+PAUSED/m);
  expect(ledger).toContain('Qual centro de custo?');
  await expect(
    window()
      .getByRole('tree', { name: 'Loops' })
      .getByRole('treeitem', { name: 'Pergunta: Qual centro de custo? Trava o loop.' }),
  ).toBeVisible();
});

test('the embedded page follows a switch of the VS Code theme', async () => {
  changeUserSetting('workbench.colorTheme', 'Default Light Modern');
  await expect(embedded().locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(embedded().getByRole('heading', { level: 1, name: 'Supplier form' })).toBeVisible();
  await saveShot(window(), 'embedded-loop-light');
  changeUserSetting('workbench.colorTheme', 'Default Dark Modern');
  await expect(embedded().locator('html')).toHaveAttribute('data-theme', 'dark');
  const tab = window().getByRole('tab', { name: /^Loop epic-9/ });
  await tab.hover();
  await tab.getByRole('button', { name: /^Close/ }).click();
  await expect(window().getByRole('tab', { name: /^Loop epic-9/ })).toHaveCount(0);
});

test('signing in from the embedded machine setup runs the command of the service in a VS Code terminal', async () => {
  await runCommand(window(), 'Crowd Control: Configurar a máquina');
  const step = embedded()
    .getByRole('region', { name: 'Claude Code', exact: true })
    .getByRole('button', { name: /^Claude Code/ });
  await expect(step).not.toContainText('Não conferido');
  if ((await step.getAttribute('aria-expanded')) !== 'true') await step.click();
  await embedded().getByRole('button', { name: 'Entrar na conta Sem login no terminal' }).click();
  await expect(
    embedded().getByRole('region', { name: 'Terminal aberto no VS Code' }),
  ).toBeVisible();
  await expect.poll(() => loginRecords().length).toBe(1);
  const [started] = loginRecords();
  expect(started?.argv).toEqual([]);
  const opening = (await terminalOpenings(TARGET)).at(0);
  expect(opening?.command).toContain(`CLAUDE_CONFIG_DIR=`);
  expect(opening?.command).toContain(unsigned.configDirectory);
  await expect(window().getByRole('textbox', { name: /^Terminal 1, Crowd Control/ })).toBeVisible();
  await saveShot(window(), 'embedded-machine-terminal');
  process.kill(started?.pid ?? 0, 'SIGINT');
  await expect
    .poll(async () => (await terminalOpenings(TARGET)).at(0))
    .toMatchObject({ end: 'exited', exitCode: 0 });
});
