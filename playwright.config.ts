import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

export const E2E_PORT = Number(process.env.CROWD_CONTROL_E2E_PORT ?? 4320);
export const E2E_ORIGIN = `http://127.0.0.1:${String(E2E_PORT)}`;
export const E2E_DIRECTORY = join(
  import.meta.dirname,
  '.local',
  process.env.CROWD_CONTROL_E2E_NAME ?? 'e2e',
);
export const E2E_HOME = join(E2E_DIRECTORY, 'home');
export const E2E_CLAUDE_HOME = join(E2E_DIRECTORY, 'claude-home');
export const E2E_PROJECTS = join(E2E_DIRECTORY, 'projects');
export const E2E_PROJECT_NAME = 'loja';
export const E2E_LOOP_SCOPE = 'epic-9';
export const E2E_SERVICE_LOG = join(E2E_DIRECTORY, 'service.log');
const E2E_WEB_DIST = join(import.meta.dirname, '.local', 'web-proofs');
const E2E_PROGRAMS = join(E2E_DIRECTORY, 'bin');
const E2E_PERSONAL_SKILLS = join(E2E_DIRECTORY, 'personal-skills');
const DAEMON_FIXTURES = join(import.meta.dirname, 'apps', 'daemon', 'fixtures');
const DELIVER_SKILL =
  '---\nname: deliver\ndescription: Takes a finished branch to an open review.\n---\n';

const E2E_KEY_FILE = '.env.local';
const E2E_ADAPTER = {
  code: { provider: 'github', secret: { file: E2E_KEY_FILE, key: 'GITHUB_TOKEN' } },
  design: { provider: 'canvas', secret: { file: E2E_KEY_FILE, key: 'DESIGN_API_KEY' } },
  local_env: {
    file: E2E_KEY_FILE,
    required: {
      GITHUB_TOKEN: 'reads the reviews',
      BOARD_API_TOKEN: 'reads the board',
      DESIGN_API_KEY: 'reads the design',
    },
  },
  fixture_fixes: { gh: 'gh auth login' },
};
const FAKE_PROGRAMS: Record<string, string> = {
  gh: 'printf "fake sign in (%s). Code: " "$*"; read -r code; echo "got ${#code} characters"; exit 0',
  claude:
    'if [ "$1" = --version ]; then echo "9.9.9 (Claude Code)"; exit 0; fi; echo "fake claude in $CLAUDE_CONFIG_DIR"; touch "$CLAUDE_CONFIG_DIR/scripted-login"',
};

if (!process.env.CROWD_CONTROL_E2E_PREPARED) {
  rmSync(E2E_DIRECTORY, { recursive: true, force: true });
  mkdirSync(E2E_HOME, { recursive: true });
  mkdirSync(E2E_CLAUDE_HOME, { recursive: true });
  const projectClaude = join(E2E_PROJECTS, E2E_PROJECT_NAME, '.claude');
  mkdirSync(join(projectClaude, 'skills', 'deliver'), { recursive: true });
  mkdirSync(join(projectClaude, 'loops'), { recursive: true });
  mkdirSync(E2E_PERSONAL_SKILLS, { recursive: true });
  writeFileSync(join(projectClaude, 'skills', 'deliver', 'SKILL.md'), DELIVER_SKILL);
  for (const skill of ['workflow-loop', 'queue', 'setup-project']) {
    cpSync(join(DAEMON_FIXTURES, skill), join(projectClaude, 'skills', skill), { recursive: true });
  }
  const fixtureAdapter = JSON.parse(
    readFileSync(join(DAEMON_FIXTURES, 'projeto.json'), 'utf8'),
  ) as Record<string, unknown>;
  writeFileSync(
    join(projectClaude, 'projeto.json'),
    JSON.stringify({ ...fixtureAdapter, ...E2E_ADAPTER }),
  );
  writeFileSync(
    join(E2E_PROJECTS, E2E_PROJECT_NAME, '.env.fixture'),
    'BOARD_TOKEN=fixture-board-token\n',
  );
  writeFileSync(join(E2E_PROJECTS, E2E_PROJECT_NAME, E2E_KEY_FILE), 'GITHUB_TOKEN=from-before\n');
  mkdirSync(E2E_PROGRAMS, { recursive: true });
  for (const [name, body] of Object.entries(FAKE_PROGRAMS)) {
    writeFileSync(join(E2E_PROGRAMS, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  }
  writeFileSync(
    join(E2E_PROJECTS, E2E_PROJECT_NAME, 'report.md'),
    '# Review report\n\nBoth reviewers read the change.\n',
  );
  for (const scope of [E2E_LOOP_SCOPE, 'to-close', 'to-finish', 'to-steer']) {
    cpSync(
      join(DAEMON_FIXTURES, 'loops', `${scope}.md`),
      join(projectClaude, 'loops', `${scope}.md`),
    );
  }
  mkdirSync(join(E2E_PROJECTS, 'estoque'), { recursive: true });
  process.env.CROWD_CONTROL_E2E_PREPARED = '1';
}

export default defineConfig({
  testDir: 'e2e',
  outputDir: join(E2E_DIRECTORY, 'results'),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  reporter: [['list']],
  timeout: 1000 * 30, // 30 s
  use: {
    baseURL: E2E_ORIGIN,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    locale: 'pt-BR',
    timezoneId: 'UTC',
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 820 } },
      testIgnore: /responsive\.spec\.ts/,
    },
    { name: 'phone', use: { ...devices['Pixel 7'] }, testMatch: /responsive\.spec\.ts/ },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
      testMatch: /assistant-(line|face|signs|states|circle|spectrum|full-window)\.spec\.ts/,
    },
  ],
  webServer: {
    command: `pnpm --filter @crowd-control/daemon start > "${E2E_SERVICE_LOG}" 2>&1`,
    url: `${E2E_ORIGIN}/api/info`,
    reuseExistingServer: false,
    timeout: 1000 * 60, // 1 min
    env: {
      CROWD_CONTROL_PORT: String(E2E_PORT),
      CROWD_CONTROL_HOME: E2E_HOME,
      CLAUDE_CONFIG_DIR: E2E_CLAUDE_HOME,
      CROWD_CONTROL_ENGINE: 'scripted',
      CROWD_CONTROL_SYSTEM_ALERTS: 'off',
      CROWD_CONTROL_SOURCE_WATCH: 'off',
      CROWD_CONTROL_PERSONAL_SKILLS: E2E_PERSONAL_SKILLS,
      CROWD_CONTROL_WEB_DIST: process.env.CROWD_CONTROL_E2E_WEB_DIST ?? E2E_WEB_DIST,
      CROWD_CONTROL_BROWSE_ROOT: E2E_PROJECTS,
      PATH: [E2E_PROGRAMS, process.env.PATH ?? ''].join(delimiter),
    },
  },
});
