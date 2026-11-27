import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { serviceRecordSchema, type ServiceRecord } from '@crowd-control/protocol';
import { expect, test } from '@playwright/test';
import {
  REPOSITORY,
  VSCODE_E2E_CLAUDE_HOME,
  VSCODE_E2E_PROGRAMS,
  VSCODE_E2E_PROJECT,
  VSCODE_E2E_STARTED_HOME,
  VSCODE_E2E_STARTED_PORT,
} from './playwright.config.ts';
import {
  closeEditor,
  crowdControlStatus,
  launchEditor,
  type LaunchedEditor,
  processesOfTheTestEditor,
  saveShot,
} from './vscode.ts';

const START_COMMAND = [
  `CROWD_CONTROL_PORT=${String(VSCODE_E2E_STARTED_PORT)}`,
  'CROWD_CONTROL_ENGINE=scripted',
  'CROWD_CONTROL_SYSTEM_ALERTS=off',
  'CROWD_CONTROL_SOURCE_WATCH=off',
  `CLAUDE_CONFIG_DIR='${VSCODE_E2E_CLAUDE_HOME}'`,
  `PATH='${VSCODE_E2E_PROGRAMS}':"$PATH"`,
  `exec pnpm --dir '${REPOSITORY}' --filter @crowd-control/daemon start`,
].join(' ');

let editor: LaunchedEditor | undefined;
let started: ServiceRecord | undefined;

function announced(): ServiceRecord | undefined {
  try {
    return serviceRecordSchema.parse(
      JSON.parse(readFileSync(join(VSCODE_E2E_STARTED_HOME, 'service.json'), 'utf8')),
    );
  } catch {
    return undefined;
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function answers(): Promise<boolean> {
  try {
    await fetch(`http://127.0.0.1:${String(VSCODE_E2E_STARTED_PORT)}/api/info`);
    return true;
  } catch {
    return false;
  }
}

test.afterAll(async () => {
  await closeEditor(editor);
  editor = undefined;
  await expect.poll(processesOfTheTestEditor).toEqual([]);
  if (started && isAlive(started.pid)) process.kill(started.pid, 'SIGTERM');
  await expect.poll(answers).toBe(false);
});

test('the extension starts the service when none runs, again when it dies, and leaves it running', async () => {
  expect(announced()).toBeUndefined();
  editor = await launchEditor({
    folder: VSCODE_E2E_PROJECT,
    environment: { CROWD_CONTROL_HOME: VSCODE_E2E_STARTED_HOME },
    settings: { 'crowdControl.serviceCommand': START_COMMAND },
  });
  const status = crowdControlStatus(editor.window);
  await expect(status).toHaveAccessibleName('Crowd Control: Nada espera por você.');
  started = announced();
  expect(started?.port).toBe(VSCODE_E2E_STARTED_PORT);

  await status.click();
  await expect(
    editor.window.getByText(`Endereço: http://127.0.0.1:${String(VSCODE_E2E_STARTED_PORT)}`),
  ).toBeVisible();
  await expect(editor.window.getByText('Estado: conectado.')).toBeVisible();
  await saveShot(editor.window, 'service-started');

  const first = started;
  if (!first) throw new Error('the started service did not announce itself');
  process.kill(first.pid, 'SIGTERM');
  await expect.poll(() => announced()?.pid ?? first.pid).not.toBe(first.pid);
  started = announced();
  await expect(status).toHaveAccessibleName('Crowd Control: Nada espera por você.');

  await closeEditor(editor);
  editor = undefined;
  expect(started && isAlive(started.pid)).toBe(true);
  expect(await answers()).toBe(true);
});
