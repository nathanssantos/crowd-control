import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { E2E_CLAUDE_HOME, E2E_PROJECT_NAME, E2E_PROJECTS } from '../playwright.config.ts';
import { expectNoHorizontalScroll, signInWithProject } from './support.ts';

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

async function openObservation(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Configurações' }).click();
  await page.getByRole('link', { name: 'Sessões do terminal…' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sessões do terminal' })).toBeVisible();
}

test('the hooks are shown, written after the click, report a terminal session and are undone', async ({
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
  const quiet = (await (await page.request.get('/api/workspace')).json()) as {
    terminals: Record<string, unknown>;
  };
  expect(quiet.terminals).toEqual({});
  terminalSays('SessionStart', { source: 'startup' });
  terminalSays('UserPromptSubmit', { prompt: 'Fix the total of the cart' });
  await page.getByRole('link', { name: 'Início' }).click();
  const row = page
    .getByRole('region', { name: 'Sessões' })
    .getByRole('link', { name: /Fix the total of the cart/ });
  await expect(row).toContainText('Trabalhando');
  await expect(row).toContainText('Só leitura');

  terminalSays('PermissionRequest', {
    tool_name: 'AskUserQuestion',
    tool_input: {
      questions: [{ question: 'Round up or down?', options: [{ label: 'Up' }, { label: 'Down' }] }],
    },
  });
  const waiting = page
    .getByRole('region', { name: 'Precisa de você' })
    .getByRole('listitem')
    .filter({ hasText: 'Round up or down?' });
  await expect(waiting).toContainText('Responda no terminal');
  await expect(waiting.getByRole('button')).toHaveCount(0);
  await expect(waiting.getByRole('radio')).toHaveCount(0);

  await waiting.getByRole('link', { name: 'Ver a conversa' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /Fix the total/ })).toBeVisible();
  await expect(page.getByText('The four checks now run side by side.')).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expectNoHorizontalScroll(page);

  terminalSays('PostToolBatch');
  await expect(page.getByText('Round up or down?')).toBeHidden();
  terminalSays('SessionEnd', { reason: 'prompt_input_exit' });
  await expect(page.getByText('Esta sessão não está mais aberta no terminal')).toBeVisible();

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
