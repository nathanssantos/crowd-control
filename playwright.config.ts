import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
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
const E2E_PERSONAL_SKILLS = join(E2E_DIRECTORY, 'personal-skills');
const DAEMON_FIXTURES = join(import.meta.dirname, 'apps', 'daemon', 'fixtures');
const DELIVER_SKILL =
  '---\nname: deliver\ndescription: Takes a finished branch to an open review.\n---\n';

if (!process.env.CROWD_CONTROL_E2E_PREPARED) {
  rmSync(E2E_DIRECTORY, { recursive: true, force: true });
  mkdirSync(E2E_HOME, { recursive: true });
  mkdirSync(E2E_CLAUDE_HOME, { recursive: true });
  const projectClaude = join(E2E_PROJECTS, E2E_PROJECT_NAME, '.claude');
  mkdirSync(join(projectClaude, 'skills', 'deliver'), { recursive: true });
  mkdirSync(join(projectClaude, 'loops'), { recursive: true });
  mkdirSync(E2E_PERSONAL_SKILLS, { recursive: true });
  writeFileSync(join(projectClaude, 'skills', 'deliver', 'SKILL.md'), DELIVER_SKILL);
  for (const skill of ['workflow-loop', 'queue', 'setup-project', 'log-time']) {
    cpSync(join(DAEMON_FIXTURES, skill), join(projectClaude, 'skills', skill), { recursive: true });
  }
  for (const file of ['projeto.json', 'deliveries.json']) {
    cpSync(join(DAEMON_FIXTURES, file), join(projectClaude, file));
  }
  writeFileSync(
    join(E2E_PROJECTS, E2E_PROJECT_NAME, '.env.fixture'),
    'BOARD_TOKEN=fixture-board-token\n',
  );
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
  ],
  webServer: {
    command: 'pnpm --filter @crowd-control/daemon start',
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
      ...(process.env.CROWD_CONTROL_E2E_WEB_DIST
        ? { CROWD_CONTROL_WEB_DIST: process.env.CROWD_CONTROL_E2E_WEB_DIST }
        : {}),
      CROWD_CONTROL_BROWSE_ROOT: E2E_PROJECTS,
    },
  },
});
