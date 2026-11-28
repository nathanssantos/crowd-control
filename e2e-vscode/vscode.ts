import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  _electron,
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
} from '@playwright/test';
import {
  FAKE_CLAUDE_LOG,
  REPOSITORY,
  VSCODE_E2E_EXTENSIONS,
  VSCODE_E2E_PROGRAMS,
  VSCODE_E2E_SHELL_HOME,
  VSCODE_E2E_USER_DATA,
  VSCODE_SHOTS,
} from './playwright.config.ts';

const INSTALLED_VSCODE = '/Applications/Visual Studio Code.app/Contents/MacOS/Code';
const INSTALLED_VSCODE_CLI = '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code';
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
  'terminal.integrated.env.osx': {
    PATH: `${VSCODE_E2E_PROGRAMS}:\${env:PATH}`,
    FAKE_CLAUDE_LOG,
  },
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

export interface EditorProfile {
  userData: string;
  extensions: string;
  development: boolean;
}

const DEVELOPMENT_PROFILE: EditorProfile = {
  userData: VSCODE_E2E_USER_DATA,
  extensions: VSCODE_E2E_EXTENSIONS,
  development: true,
};

const FAKE_CLAUDE = join(VSCODE_E2E_PROGRAMS, 'claude');
const SHARED_DATA = 'shared-data';

export function sharedDataOf(profile: EditorProfile): string {
  return join(profile.userData, SHARED_DATA);
}

export function editorEnvironment(extra: Record<string, string>): Record<string, string> {
  const environment = cleanEnvironment({
    PATH: [VSCODE_E2E_PROGRAMS, process.env.PATH ?? ''].join(':'),
    FAKE_CLAUDE_LOG,
    ...extra,
  });
  const found = execFileSync('/bin/sh', ['-c', 'command -v claude'], {
    env: environment,
    encoding: 'utf8',
  }).trim();
  if (found !== FAKE_CLAUDE) {
    throw new Error(`the real claude could be reached from the editor: ${found}`);
  }
  return environment;
}

export function installPackagedExtension(vsix: string, profile: EditorProfile): number {
  const started = Date.now();
  execFileSync(
    process.env.CROWD_CONTROL_VSCODE_CLI ?? INSTALLED_VSCODE_CLI,
    [
      '--install-extension',
      vsix,
      '--force',
      `--extensions-dir=${profile.extensions}`,
      `--user-data-dir=${profile.userData}`,
      `--shared-data-dir=${sharedDataOf(profile)}`,
    ],
    { env: editorEnvironment({}), stdio: 'pipe' },
  );
  return Date.now() - started;
}

export async function launchEditor(options: {
  folder: string;
  environment: Record<string, string>;
  settings?: Record<string, unknown>;
  profile?: EditorProfile;
  chromiumFlags?: string[];
}): Promise<LaunchedEditor> {
  const profile = options.profile ?? DEVELOPMENT_PROFILE;
  const settingsFolder = join(profile.userData, 'User');
  mkdirSync(settingsFolder, { recursive: true });
  writeFileSync(
    join(settingsFolder, 'settings.json'),
    JSON.stringify({ ...USER_SETTINGS, ...options.settings }, null, 2),
  );
  const app = await _electron.launch({
    executablePath: editorExecutable(),
    args: [
      ...(profile.development ? [`--extensionDevelopmentPath=${EXTENSION}`] : []),
      `--user-data-dir=${profile.userData}`,
      `--shared-data-dir=${sharedDataOf(profile)}`,
      `--extensions-dir=${profile.extensions}`,
      '--disable-workspace-trust',
      '--skip-welcome',
      '--skip-release-notes',
      '--disable-telemetry',
      '--disable-updates',
      '--force-disable-user-env',
      '--new-window',
      ...(options.chromiumFlags ?? []),
      options.folder,
    ],
    env: editorEnvironment(options.environment),
    timeout: LAUNCH_TIMEOUT_MS,
  });
  const window = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }: EditorMainProcess, bounds: WindowBounds) => {
    for (const each of BrowserWindow.getAllWindows()) each.setBounds(bounds);
  }, WINDOW);
  await window.waitForLoadState('domcontentloaded');
  await expect.poll(() => sharedStoragesOf(profile).length).toBeGreaterThan(0);
  const outside = sharedStoragesOf(profile).filter(
    (path) => !path.startsWith(sharedDataOf(profile)),
  );
  if (outside.length > 0) {
    await app.close();
    throw new Error(
      `the test editor opened a shared storage outside its folder: ${outside.join(', ')}`,
    );
  }
  return { app, window };
}

const SHARED_STORAGE_LINE = /\[shared storage\] Creating shared storage database at '([^']+)'/u;

function sharedStoragesOf(profile: EditorProfile): string[] {
  const logs = join(profile.userData, 'logs');
  return readdirSync(logs, { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith('main.log'))
    .flatMap((path) => {
      const found = SHARED_STORAGE_LINE.exec(readFileSync(join(logs, path), 'utf8'));
      return found?.[1] ? [found[1]] : [];
    });
}

export async function closeEditor(editor: LaunchedEditor | undefined): Promise<void> {
  if (editor) await editor.app.close();
}

export function processesOfTheTestEditor(userData: string = VSCODE_E2E_USER_DATA): string[] {
  const listing = execFileSync('ps', ['-axww', '-o', 'pid=,command='], { encoding: 'utf8' });
  return listing.split('\n').filter((line) => line.includes(`--user-data-dir=${userData}`));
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
  const input = window.getByRole('textbox', { name: 'Type the name of a command to run.' });
  await expect(input).toBeFocused();
  await input.fill(`>${title}`);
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

export function changeUserSetting(key: string, value: unknown): void {
  const file = join(VSCODE_E2E_USER_DATA, 'User', 'settings.json');
  const current = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  writeFileSync(file, JSON.stringify({ ...current, [key]: value }, null, 2));
}
