import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AssistantSnapshot } from '@crowd-control/protocol';
import { expect, type Page, test } from '@playwright/test';
import { E2E_ORIGIN, E2E_PROJECT_NAME, E2E_PROJECTS } from '../playwright.config.ts';
import { postToService, signIn } from './support.ts';

const NAME = 'Case';
const SHOP = join(E2E_PROJECTS, E2E_PROJECT_NAME);
const GARAGE = join(E2E_PROJECTS, 'garagem');
const EARLIER_TESTS = join(E2E_PROJECTS, 'testes-anteriores');
const BEHIND = join(E2E_PROJECTS, 'deposito');
const STUDIO = join(E2E_PROJECTS, 'estudio');
const CHANGED_TO_STUDIO = /Você passa a conversar com Estúdio/;
const CALL_OPEN = 'Em conversa, pode falar';
const A_STORY_IS_TOLD_MS = 1000 * 20; // 20 s

async function snapshotOf(page: Page): Promise<AssistantSnapshot> {
  const response = await page.request.get(`${E2E_ORIGIN}/api/assistant`, {
    headers: { origin: E2E_ORIGIN },
  });
  return (await response.json()) as AssistantSnapshot;
}

async function heard(page: Page, text: string): Promise<boolean> {
  const response = await page.request.post(`${E2E_ORIGIN}/api/assistant/simulate`, {
    headers: { origin: E2E_ORIGIN },
    data: { kind: 'say', text, durationMs: 300 },
  });
  return ((await response.json()) as { heard: boolean }).heard;
}

async function leaveWhatEarlierTestsLeft(page: Page): Promise<void> {
  await postToService(page, '/assistant/window-assistant', {
    folders: [EARLIER_TESTS],
    windowId: 'w0',
  });
  await postToService(page, '/assistant/simulate', { kind: 'hand_over', terminalId: null });
  await postToService(page, '/assistant/mute', { muted: true });
  await expect.poll(async () => (await snapshotOf(page)).view.status.conversation).toBe('asleep');
}

async function openFaceOf(page: Page, folder: string): Promise<void> {
  await page.goto(`/assistant?folder=${encodeURIComponent(folder)}`);
  await expect(page.getByRole('heading', { level: 1, name: NAME })).toBeVisible();
}

function stateLine(page: Page) {
  return page.getByRole('status');
}

test('each VS Code window shows the assistant of its own folder, and its stop acts on it alone', async ({
  page,
}) => {
  await signIn(page);
  await postToService(page, '/settings', {
    assistant: { name: NAME, wakeByVoice: false, voiceOn: true, speechVolume: 0.8 },
  });
  await leaveWhatEarlierTestsLeft(page);
  await postToService(page, '/assistant/window-assistant', { folders: [SHOP], windowId: 'w1' });
  await postToService(page, '/assistant/talk', { action: 'tap' });
  expect(await heard(page, 'conta uma história')).toBe(true);
  await expect.poll(async () => (await snapshotOf(page)).view.status.state).toBe('speaking');
  await postToService(page, '/assistant/window-assistant', { folders: [GARAGE], windowId: 'w2' });

  await openFaceOf(page, GARAGE);
  await expect(stateLine(page)).toContainText(CALL_OPEN);

  await openFaceOf(page, SHOP);
  await expect(stateLine(page)).toContainText('Falando');
  await page.getByRole('button', { name: 'Calar' }).click();
  await expect(stateLine(page)).not.toContainText('Falando');

  await openFaceOf(page, GARAGE);
  await expect(stateLine(page)).toContainText(CALL_OPEN);
  await postToService(page, '/assistant/talk', { action: 'tap' });
  await expect
    .poll(async () => (await snapshotOf(page)).view.windows[SHOP]?.status.state, {
      timeout: A_STORY_IS_TOLD_MS,
    })
    .toBe('idle');
});

test('a window behind shows its own face as soon as it loads, and the window in front keeps the front and the microphone', async ({
  page,
}) => {
  mkdirSync(BEHIND, { recursive: true });
  await signIn(page);
  await postToService(page, '/settings', { assistant: { name: NAME, wakeByVoice: false } });
  await leaveWhatEarlierTestsLeft(page);
  await postToService(page, '/assistant/window-assistant', { folders: [GARAGE], windowId: 'w2' });
  await postToService(page, '/assistant/window-face', { folder: BEHIND });

  const { view } = await snapshotOf(page);
  expect(view.front).toBe(GARAGE);
  expect(view.windows[BEHIND]?.status).toMatchObject({
    conversation: 'asleep',
    microphoneOpen: false,
  });
  await openFaceOf(page, BEHIND);
  await expect(stateLine(page)).toContainText('Pronto');
});

test('the change of assistant closes with its X on the face without a folder, and never shows on the face of a window', async ({
  page,
}) => {
  mkdirSync(join(STUDIO, '.claude'), { recursive: true });
  writeFileSync(
    join(STUDIO, '.claude', 'assistant.md'),
    '---\nname: Estúdio\nhonestidade: 90\nhumor: 75\n---\nVocê é {nome}.\n',
  );
  await signIn(page);
  await postToService(page, '/settings', { assistant: { name: NAME, wakeByVoice: false } });
  await leaveWhatEarlierTestsLeft(page);
  const registered = await page.request.post(`${E2E_ORIGIN}/api/projects`, {
    data: { path: STUDIO, name: 'Estúdio' },
    headers: { origin: E2E_ORIGIN },
  });
  expect(registered.ok()).toBe(true);
  const { project } = (await registered.json()) as { project: { id: string } };
  try {
    await postToService(page, '/assistant/window-assistant', { folders: [STUDIO], windowId: 'w3' });

    await openFaceOf(page, STUDIO);
    await expect(page.getByText(CHANGED_TO_STUDIO)).toHaveCount(0);

    await page.goto('/assistant');
    await expect(page.getByText(CHANGED_TO_STUDIO)).toBeVisible();
    await page.getByRole('button', { name: 'Fechar aviso' }).click();
    await expect(page.getByText(CHANGED_TO_STUDIO)).toHaveCount(0);
    await page.reload();
    await expect(stateLine(page)).toBeVisible();
    await expect(page.getByText(CHANGED_TO_STUDIO)).toHaveCount(0);
  } finally {
    await page.request.delete(`${E2E_ORIGIN}/api/projects/${project.id}`, {
      headers: { origin: E2E_ORIGIN },
    });
  }
});
