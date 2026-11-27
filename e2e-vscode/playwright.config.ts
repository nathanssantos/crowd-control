import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { defineConfig } from '@playwright/test';

export const REPOSITORY = join(import.meta.dirname, '..');
export const VSCODE_E2E_PORT = 4341;
export const VSCODE_E2E_DIRECTORY = join(REPOSITORY, '.local', 'e2e-vscode');
export const VSCODE_E2E_HOME = join(VSCODE_E2E_DIRECTORY, 'home');
export const VSCODE_E2E_PROJECT = join(VSCODE_E2E_DIRECTORY, 'projects', 'loja');
export const VSCODE_E2E_USER_DATA = join(VSCODE_E2E_DIRECTORY, 'user-data');
export const VSCODE_E2E_EXTENSIONS = join(VSCODE_E2E_DIRECTORY, 'extensions');
export const VSCODE_SHOTS = join(REPOSITORY, '.local', 'shots', 'vscode');
export const VSCODE_E2E_STARTED_PORT = 4342;
export const VSCODE_E2E_STARTED_HOME = join(VSCODE_E2E_DIRECTORY, 'home-started');
export const VSCODE_E2E_CLAUDE_HOME = join(VSCODE_E2E_DIRECTORY, 'claude-home');
export const VSCODE_E2E_PROGRAMS = join(VSCODE_E2E_DIRECTORY, 'bin');
export const VSCODE_E2E_SHELL_HOME = join(VSCODE_E2E_DIRECTORY, 'shell-home');
const DAEMON_FIXTURES = join(REPOSITORY, 'apps', 'daemon', 'fixtures');
const PROJECT_CLAUDE = join(VSCODE_E2E_PROJECT, '.claude');
const SERVICE_LOG = join(VSCODE_E2E_DIRECTORY, 'service.log');
const FAKE_CLAUDE =
  'if [ "$1" = --version ]; then echo "9.9.9 (Claude Code)"; exit 0; fi; echo "fake claude"';

if (!process.env.CROWD_CONTROL_VSCODE_E2E_PREPARED) {
  rmSync(VSCODE_E2E_DIRECTORY, { recursive: true, force: true });
  for (const directory of [
    VSCODE_E2E_HOME,
    VSCODE_E2E_PROJECT,
    VSCODE_E2E_USER_DATA,
    VSCODE_E2E_EXTENSIONS,
    VSCODE_E2E_CLAUDE_HOME,
    VSCODE_E2E_PROGRAMS,
    VSCODE_SHOTS,
    VSCODE_E2E_SHELL_HOME,
    join(PROJECT_CLAUDE, 'loops'),
  ]) {
    mkdirSync(directory, { recursive: true });
  }
  writeFileSync(join(VSCODE_E2E_PROJECT, 'README.md'), '# Loja\n');
  writeFileSync(join(VSCODE_E2E_SHELL_HOME, '.zshrc'), "PROMPT='%1~ %# '\n");
  for (const skill of ['queue', 'workflow-loop']) {
    cpSync(join(DAEMON_FIXTURES, skill), join(PROJECT_CLAUDE, 'skills', skill), {
      recursive: true,
    });
  }
  cpSync(join(DAEMON_FIXTURES, 'projeto.json'), join(PROJECT_CLAUDE, 'projeto.json'));
  cpSync(join(DAEMON_FIXTURES, 'loops', 'epic-9.md'), join(PROJECT_CLAUDE, 'loops', 'epic-9.md'));
  writeFileSync(
    join(VSCODE_E2E_HOME, 'env'),
    `CROWD_CONTROL_PORT=${String(VSCODE_E2E_PORT)}\nCROWD_CONTROL_ENGINE=scripted\n`,
  );
  writeFileSync(join(VSCODE_E2E_PROGRAMS, 'claude'), `#!/bin/sh\n${FAKE_CLAUDE}\n`, {
    mode: 0o755,
  });
  process.env.CROWD_CONTROL_VSCODE_E2E_PREPARED = '1';
}

export default defineConfig({
  testDir: '.',
  testMatch: /\.spec\.ts$/,
  outputDir: join(VSCODE_E2E_DIRECTORY, 'results'),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  reporter: [['list']],
  timeout: 1000 * 90, // 90 s
  expect: { timeout: 1000 * 10 }, // 10 s
  webServer: {
    command: `pnpm --filter @crowd-control/daemon start > "${SERVICE_LOG}" 2>&1`,
    cwd: REPOSITORY,
    url: `http://127.0.0.1:${String(VSCODE_E2E_PORT)}/api/info`,
    reuseExistingServer: false,
    timeout: 1000 * 60, // 1 min
    env: {
      CROWD_CONTROL_PORT: String(VSCODE_E2E_PORT),
      CROWD_CONTROL_HOME: VSCODE_E2E_HOME,
      CLAUDE_CONFIG_DIR: VSCODE_E2E_CLAUDE_HOME,
      CROWD_CONTROL_ENGINE: 'scripted',
      CROWD_CONTROL_SYSTEM_ALERTS: 'off',
      CROWD_CONTROL_SOURCE_WATCH: 'off',
      CROWD_CONTROL_PERSONAL_SKILLS: join(VSCODE_E2E_DIRECTORY, 'personal-skills'),
      CROWD_CONTROL_BROWSE_ROOT: join(VSCODE_E2E_DIRECTORY, 'projects'),
      PATH: [VSCODE_E2E_PROGRAMS, process.env.PATH ?? ''].join(delimiter),
    },
  },
});
