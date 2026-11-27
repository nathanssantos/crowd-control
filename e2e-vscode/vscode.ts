import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  _electron,
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
} from '@playwright/test';
import {
  REPOSITORY,
  VSCODE_E2E_EXTENSIONS,
  VSCODE_E2E_SHELL_HOME,
  VSCODE_E2E_USER_DATA,
  VSCODE_SHOTS,
} from './playwright.config.ts';

const INSTALLED_VSCODE = '/Applications/Visual Studio Code.app/Contents/MacOS/Code';
const EXTENSION = join(REPOSITORY, 'apps', 'extension');
const WINDOW = { x: 40, y: 40, width: 1280, height: 820 };
const INHERITED_BY_THE_EDITOR =
  /^(?:VSCODE_|ELECTRON_|TERM_PROGRAM|CROWD_CONTROL_|CLAUDE_CONFIG_DIR$)/;
const LAUNCH_TIMEOUT_MS = 1000 * 60; // 1 min

const USER_SETTINGS = {
  'workbench.startupEditor': 'none',
  'workbench.tips.enabled': false,
  'workbench.secondarySideBar.defaultVisibility': 'hidden',
  'workbench.enableExperiments': false,
  'window.restoreWindows': 'none',
  'window.commandCenter': false,
  'telemetry.telemetryLevel': 'off',
  'update.mode': 'none',
  'extensions.autoUpdate': false,
  'extensions.autoCheckUpdates': false,
  'extensions.ignoreRecommendations': true,
  'chat.disableAIFeatures': true,
  'git.enabled': false,
  'security.workspace.trust.enabled': false,
  'terminal.integrated.profiles.osx': {
    e2e: { path: '/bin/zsh', env: { ZDOTDIR: VSCODE_E2E_SHELL_HOME } },
  },
  'terminal.integrated.defaultProfile.osx': 'e2e',
  'terminal.integrated.enablePersistentSessions': false,
};

type WindowBounds = typeof WINDOW;

interface EditorMainProcess {
  BrowserWindow: { getAllWindows: () => { setBounds: (bounds: WindowBounds) => void }[] };
}

export interface LaunchedEditor {
  app: ElectronApplication;
  window: Page;
}

function editorExecutable(): string {
  return process.env.CROWD_CONTROL_VSCODE ?? INSTALLED_VSCODE;
}

function cleanEnvironment(extra: Record<string, string>): Record<string, string> {
  const kept = Object.entries(process.env).filter(
    (entry): entry is [string, string] =>
      entry[1] !== undefined && !INHERITED_BY_THE_EDITOR.test(entry[0]),
  );
  return { ...Object.fromEntries(kept), ...extra };
}

export async function launchEditor(options: {
  folder: string;
  environment: Record<string, string>;
  settings?: Record<string, unknown>;
}): Promise<LaunchedEditor> {
  const settingsFolder = join(VSCODE_E2E_USER_DATA, 'User');
  mkdirSync(settingsFolder, { recursive: true });
  writeFileSync(
    join(settingsFolder, 'settings.json'),
    JSON.stringify({ ...USER_SETTINGS, ...options.settings }, null, 2),
  );
  const app = await _electron.launch({
    executablePath: editorExecutable(),
    args: [
      `--extensionDevelopmentPath=${EXTENSION}`,
      `--user-data-dir=${VSCODE_E2E_USER_DATA}`,
      `--extensions-dir=${VSCODE_E2E_EXTENSIONS}`,
      '--disable-workspace-trust',
      '--skip-welcome',
      '--skip-release-notes',
      '--disable-telemetry',
      '--disable-updates',
      '--new-window',
      options.folder,
    ],
    env: cleanEnvironment(options.environment),
    timeout: LAUNCH_TIMEOUT_MS,
  });
  const window = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }: EditorMainProcess, bounds: WindowBounds) => {
    for (const each of BrowserWindow.getAllWindows()) each.setBounds(bounds);
  }, WINDOW);
  await window.waitForLoadState('domcontentloaded');
  return { app, window };
}

export async function closeEditor(editor: LaunchedEditor | undefined): Promise<void> {
  if (editor) await editor.app.close();
}

export function processesOfTheTestEditor(): string[] {
  const listing = execFileSync('ps', ['-axww', '-o', 'pid=,command='], { encoding: 'utf8' });
  return listing
    .split('\n')
    .filter((line) => line.includes(`--user-data-dir=${VSCODE_E2E_USER_DATA}`));
}

export async function saveShot(window: Page, name: string): Promise<string> {
  const path = join(VSCODE_SHOTS, `${name}.png`);
  await window.screenshot({ path });
  return path;
}

export function crowdControlStatus(window: Page): Locator {
  return window.getByRole('status').getByRole('button', { name: /^Crowd Control:/ });
}

export function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function runCommand(window: Page, title: string): Promise<void> {
  await window.keyboard.press('F1');
  await window.keyboard.type(title);
  await window
    .getByRole('option', { name: new RegExp(`^${escaped(title)}`) })
    .first()
    .waitFor();
  await window.keyboard.press('Enter');
}

export async function openTerminal(window: Page, number: number): Promise<Locator> {
  await runCommand(window, 'Terminal: Create New Terminal');
  const input = window.getByRole('textbox', { name: new RegExp(`^Terminal ${String(number)}, `) });
  await expect(input).toBeFocused();
  return input;
}
