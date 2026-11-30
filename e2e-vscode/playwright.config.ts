import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { defineConfig } from '@playwright/test';

export const REPOSITORY = join(import.meta.dirname, '..');
const PORT_BASE = Number(process.env.CROWD_CONTROL_VSCODE_E2E_PORT_BASE ?? 4341);
export const VSCODE_E2E_PORT = PORT_BASE;
export const VSCODE_E2E_DIRECTORY = join(REPOSITORY, '.local', 'e2e-vscode');
export const VSCODE_E2E_HOME = join(VSCODE_E2E_DIRECTORY, 'home');
export const VSCODE_E2E_PROJECT = join(VSCODE_E2E_DIRECTORY, 'projects', 'loja');
export const VSCODE_E2E_USER_DATA = join(VSCODE_E2E_DIRECTORY, 'ud0');
export const VSCODE_E2E_EXTENSIONS = join(VSCODE_E2E_DIRECTORY, 'extensions');
export const VSCODE_SHOTS = join(REPOSITORY, '.local', 'shots', 'vscode');
export const DICTATION_PROJECT = join(VSCODE_E2E_DIRECTORY, 'projects', 'mesa');
export const VSCODE_E2E_STARTED_PORT = PORT_BASE + 1;
export const VSCODE_E2E_STARTED_HOME = join(VSCODE_E2E_DIRECTORY, 'home-started');
export const VSCODE_E2E_CLAUDE_HOME = join(VSCODE_E2E_DIRECTORY, 'claude-home');
export const VSCODE_E2E_PROGRAMS = join(VSCODE_E2E_DIRECTORY, 'bin');
export const VSCODE_E2E_SHELL_HOME = join(VSCODE_E2E_DIRECTORY, 'shell-home');
export const ACCOUNTS_E2E_PORT = PORT_BASE + 2;
export const ACCOUNTS_E2E_HOME = join(VSCODE_E2E_DIRECTORY, 'home-accounts');
export const ACCOUNTS_E2E_CLAUDE_HOME = join(VSCODE_E2E_DIRECTORY, 'claude-home-accounts');
export const ACCOUNTS_E2E_PROJECT = join(VSCODE_E2E_DIRECTORY, 'projects', 'caixa');
export const EMBEDDED_E2E_PROJECT = join(VSCODE_E2E_DIRECTORY, 'projects', 'oficina');
export const EMBEDDED_E2E_LEDGER = join(EMBEDDED_E2E_PROJECT, '.claude', 'loops', 'epic-9.md');
export const FAKE_CLAUDE_LOG = join(VSCODE_E2E_DIRECTORY, 'fake-claude.jsonl');
export const PACKAGED_E2E_PORT = PORT_BASE + 3;
export const PACKAGED_E2E_DIRECTORY = join(VSCODE_E2E_DIRECTORY, 'packaged');
export const PACKAGED_E2E_HOME = join(PACKAGED_E2E_DIRECTORY, 'home');
export const PACKAGED_E2E_EXTENSIONS = join(PACKAGED_E2E_DIRECTORY, 'extensions');
export const PACKAGED_E2E_CLAUDE_HOME = join(PACKAGED_E2E_DIRECTORY, 'claude-home');
export const PACKAGED_E2E_USER_DATA = [
  join(VSCODE_E2E_DIRECTORY, 'ud-1'),
  join(VSCODE_E2E_DIRECTORY, 'ud-2'),
] as const;
export const PACKAGED_E2E_PROJECT = join(VSCODE_E2E_DIRECTORY, 'projects', 'balcao');
export const PACKAGED_VSIX = join(REPOSITORY, 'apps', 'extension', 'dist', 'crowd-control.vsix');
export const PROJECT_CONVERSATION_PORT = PORT_BASE + 4;
export const PROJECT_CONVERSATION_HOME = join(VSCODE_E2E_DIRECTORY, 'home-project-conversation');
export const PROJECT_CONVERSATION_CLAUDE_HOME = join(
  VSCODE_E2E_DIRECTORY,
  'claude-home-project-conversation',
);
export const PROJECT_CONVERSATION_ASSISTANT_HOME = join(
  VSCODE_E2E_DIRECTORY,
  'assistant-home-project-conversation',
);
export const PROJECT_CONVERSATION_PROJECT = join(VSCODE_E2E_DIRECTORY, 'projects', 'vitrine');
export const PROJECT_CONVERSATION_OTHER_PROJECT = join(VSCODE_E2E_DIRECTORY, 'projects', 'oficina');
const DAEMON_FIXTURES = join(REPOSITORY, 'apps', 'daemon', 'fixtures');
const PROJECT_CLAUDE = join(VSCODE_E2E_PROJECT, '.claude');
const FAKE_CLAUDE_SCRIPT = join(REPOSITORY, 'e2e-vscode', 'fake-claude.ts');
const FAKE_CLAUDE = [
  'if [ "$1" = --version ]; then echo "9.9.9 (Claude Code)"; exit 0; fi',
  `exec '${process.execPath}' '${FAKE_CLAUDE_SCRIPT}' "$@"`,
].join('\n');
const TEST_SHELL = [
  `export PATH='${VSCODE_E2E_PROGRAMS}':"$PATH"`,
  `export FAKE_CLAUDE_LOG='${FAKE_CLAUDE_LOG}'`,
  "PROMPT='%1~ %# '",
].join('\n');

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
    ACCOUNTS_E2E_HOME,
    ACCOUNTS_E2E_CLAUDE_HOME,
    ACCOUNTS_E2E_PROJECT,
    join(PROJECT_CLAUDE, 'loops'),
    join(EMBEDDED_E2E_PROJECT, '.claude', 'loops'),
    PACKAGED_E2E_HOME,
    PACKAGED_E2E_EXTENSIONS,
    PACKAGED_E2E_CLAUDE_HOME,
    PACKAGED_E2E_PROJECT,
    PROJECT_CONVERSATION_HOME,
    PROJECT_CONVERSATION_CLAUDE_HOME,
    PROJECT_CONVERSATION_ASSISTANT_HOME,
    PROJECT_CONVERSATION_PROJECT,
    PROJECT_CONVERSATION_OTHER_PROJECT,
  ]) {
    mkdirSync(directory, { recursive: true });
  }
  writeFileSync(join(PROJECT_CONVERSATION_PROJECT, 'README.md'), '# Vitrine\n');
  writeFileSync(join(PROJECT_CONVERSATION_OTHER_PROJECT, 'README.md'), '# Oficina\n');
  writeFileSync(join(VSCODE_E2E_PROJECT, 'README.md'), '# Loja\n');
  mkdirSync(DICTATION_PROJECT, { recursive: true });
  writeFileSync(join(DICTATION_PROJECT, 'README.md'), '# Mesa\n');
  writeFileSync(join(ACCOUNTS_E2E_PROJECT, 'README.md'), '# Caixa\n');
  writeFileSync(join(VSCODE_E2E_SHELL_HOME, '.zshrc'), `${TEST_SHELL}\n`);
  for (const skill of ['queue', 'workflow-loop']) {
    cpSync(join(DAEMON_FIXTURES, skill), join(PROJECT_CLAUDE, 'skills', skill), {
      recursive: true,
    });
  }
  cpSync(join(DAEMON_FIXTURES, 'projeto.json'), join(PROJECT_CLAUDE, 'projeto.json'));
  cpSync(
    join(DAEMON_FIXTURES, 'workflow-loop'),
    join(EMBEDDED_E2E_PROJECT, '.claude', 'skills', 'workflow-loop'),
    { recursive: true },
  );
  cpSync(join(DAEMON_FIXTURES, 'loops', 'epic-9.md'), EMBEDDED_E2E_LEDGER);
  cpSync(join(DAEMON_FIXTURES, 'loops', 'epic-9.md'), join(PROJECT_CLAUDE, 'loops', 'epic-9.md'));
  for (const [home, port] of [
    [VSCODE_E2E_HOME, VSCODE_E2E_PORT],
    [ACCOUNTS_E2E_HOME, ACCOUNTS_E2E_PORT],
  ] as const) {
    writeFileSync(
      join(home, 'env'),
      `CROWD_CONTROL_PORT=${String(port)}\nCROWD_CONTROL_ENGINE=scripted\n`,
    );
  }
  writeFileSync(
    join(PACKAGED_E2E_HOME, 'env'),
    [
      `CROWD_CONTROL_PORT=${String(PACKAGED_E2E_PORT)}`,
      'CROWD_CONTROL_ENGINE=scripted',
      'CROWD_CONTROL_SYSTEM_ALERTS=off',
      'CROWD_CONTROL_SOURCE_WATCH=off',
      `CROWD_CONTROL_PERSONAL_SKILLS=${join(VSCODE_E2E_DIRECTORY, 'personal-skills')}`,
      `CROWD_CONTROL_BROWSE_ROOT=${join(VSCODE_E2E_DIRECTORY, 'projects')}`,
      '',
    ].join('\n'),
  );
  writeFileSync(join(PACKAGED_E2E_PROJECT, 'README.md'), '# Balcão\n');
  writeFileSync(join(VSCODE_E2E_PROGRAMS, 'claude'), `#!/bin/sh\n${FAKE_CLAUDE}\n`, {
    mode: 0o755,
  });
  process.env.CROWD_CONTROL_VSCODE_E2E_PREPARED = '1';
}

function scriptedService(options: {
  port: number;
  home: string;
  claudeHome: string;
  log: string;
  environment?: Record<string, string>;
}) {
  return {
    command: `pnpm --filter @crowd-control/daemon start > "${options.log}" 2>&1`,
    cwd: REPOSITORY,
    url: `http://127.0.0.1:${String(options.port)}/api/info`,
    reuseExistingServer: false,
    timeout: 1000 * 60, // 1 min
    env: {
      CROWD_CONTROL_PORT: String(options.port),
      CROWD_CONTROL_HOME: options.home,
      CLAUDE_CONFIG_DIR: options.claudeHome,
      CROWD_CONTROL_ENGINE: 'scripted',
      CROWD_CONTROL_SYSTEM_ALERTS: 'off',
      CROWD_CONTROL_SOURCE_WATCH: 'off',
      CROWD_CONTROL_PERSONAL_SKILLS: join(VSCODE_E2E_DIRECTORY, 'personal-skills'),
      CROWD_CONTROL_BROWSE_ROOT: join(VSCODE_E2E_DIRECTORY, 'projects'),
      PATH: [VSCODE_E2E_PROGRAMS, process.env.PATH ?? ''].join(delimiter),
      ...options.environment,
    },
  };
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
  webServer: [
    scriptedService({
      port: VSCODE_E2E_PORT,
      home: VSCODE_E2E_HOME,
      claudeHome: VSCODE_E2E_CLAUDE_HOME,
      log: join(VSCODE_E2E_DIRECTORY, 'service.log'),
    }),
    scriptedService({
      port: ACCOUNTS_E2E_PORT,
      home: ACCOUNTS_E2E_HOME,
      claudeHome: ACCOUNTS_E2E_CLAUDE_HOME,
      log: join(VSCODE_E2E_DIRECTORY, 'service-accounts.log'),
    }),
    scriptedService({
      port: PROJECT_CONVERSATION_PORT,
      home: PROJECT_CONVERSATION_HOME,
      claudeHome: PROJECT_CONVERSATION_CLAUDE_HOME,
      log: join(VSCODE_E2E_DIRECTORY, 'service-project-conversation.log'),
      environment: {
        CROWD_CONTROL_ASSISTANT: 'native',
        CROWD_CONTROL_ASSISTANT_BRAIN: 'real',
        CROWD_CONTROL_ASSISTANT_SIMULATION: 'voice-and-models',
        CROWD_CONTROL_ASSISTANT_HOME: PROJECT_CONVERSATION_ASSISTANT_HOME,
      },
    }),
  ],
});
