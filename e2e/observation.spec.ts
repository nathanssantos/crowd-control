import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { E2E_CLAUDE_HOME, E2E_PROJECT_NAME, E2E_PROJECTS } from '../playwright.config.ts';
import { signInWithProject } from './support.ts';

const SETTINGS_FILE = join(E2E_CLAUDE_HOME, 'settings.json');
const PERSON_SETTINGS = `${JSON.stringify(
  { model: 'opus', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'true' }] }] } },
  null,
  2,
)}\n`;

interface Settings {
  model: string;
  hooks: Record<string, { hooks: { command: string }[] }[]>;
}

function settings(): Settings {
  return JSON.parse(readFileSync(SETTINGS_FILE, 'utf8')) as Settings;
}

function terminalSays(
  event: string,
  fields: Record<string, unknown> = {},
  environment: Record<string, string> = {},
): void {
  const command = settings().hooks.SessionStart?.[0]?.hooks[0]?.command;
  if (!command) throw new Error('the hooks are not installed');
  execFileSync('/bin/sh', ['-c', command], {
    input: JSON.stringify({
      hook_event_name: event,
      session_id: 'terminal-1',
      cwd: join(E2E_PROJECTS, E2E_PROJECT_NAME),
      ...fields,
    }),
    env: { PATH: process.env.PATH, ...environment },
  });
}

async function terminalSessions(page: Page): Promise<unknown[]> {
  const workspace = (await (await page.request.get('/api/workspace')).json()) as {
    terminals: Record<string, unknown>;
  };
  return Object.values(workspace.terminals);
}

async function openObservation(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('link', { name: 'Sessões do terminal' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sessões do terminal' })).toBeVisible();
}

test('the hooks are shown, written after the click, report a terminal session to the service and are undone', async ({
  page,
}) => {
  writeFileSync(SETTINGS_FILE, PERSON_SETTINGS);
  await signInWithProject(page);

  await openObservation(page);
  await expect(page.getByText(SETTINGS_FILE)).toBeVisible();
  await expect(page.getByText('O hook que você já tem fica como está.')).toBeVisible();
  expect(readFileSync(SETTINGS_FILE, 'utf8')).toBe(PERSON_SETTINGS);

  await page.getByRole('button', { name: 'Gravar os hooks' }).click();
  await expect(page.getByText('Ligada', { exact: true })).toBeVisible();
  expect(settings().model).toBe('opus');
  expect(settings().hooks.Stop?.[0]?.hooks[0]?.command).toBe('true');

  terminalSays('SessionStart', { source: 'startup' }, { CROWD_CONTROL_MANAGED: '1' });
  expect(await terminalSessions(page)).toEqual([]);
  terminalSays('SessionStart', { source: 'startup' });
  terminalSays('UserPromptSubmit', { prompt: 'Fix the total of the cart' });
  await expect.poll(async () => (await terminalSessions(page)).length).toBe(1);
  terminalSays('SessionEnd', { reason: 'prompt_input_exit' });

  await openObservation(page);
  await expect(page.getByText(/Último aviso recebido/)).toBeVisible();
  await page.getByRole('button', { name: 'Desfazer' }).click();
  await expect(page.getByText('Desligada', { exact: true })).toBeVisible();
  expect(readFileSync(SETTINGS_FILE, 'utf8')).toBe(PERSON_SETTINGS);
});

test('a settings file that changed after it was shown is not written', async ({ page }) => {
  writeFileSync(SETTINGS_FILE, PERSON_SETTINGS);
  await signInWithProject(page);
  await openObservation(page);
  const write = page.getByRole('button', { name: 'Gravar os hooks' });
  await expect(write).toBeVisible();
  const changed = PERSON_SETTINGS.replace('opus', 'haiku');
  writeFileSync(SETTINGS_FILE, changed);
  await write.click();
  await expect(page.getByText('Nada foi gravado.')).toBeVisible();
  expect(readFileSync(SETTINGS_FILE, 'utf8')).toBe(changed);
});
