import { join } from 'node:path';
import type { AssistantSnapshot } from '@crowd-control/protocol';
import { expect, type Page, test } from '@playwright/test';
import { E2E_ORIGIN, E2E_PROJECT_NAME, E2E_PROJECTS } from '../playwright.config.ts';
import { postToService, signIn } from './support.ts';

const NAME = 'Case';
const SHOP = join(E2E_PROJECTS, E2E_PROJECT_NAME);
const GARAGE = join(E2E_PROJECTS, 'garagem');
const CALL_OPEN = 'Em conversa, pode falar';
const A_STORY_IS_TOLD_MS = 1000 * 20; // 20 s

async function snapshotOf(page: Page): Promise<AssistantSnapshot> {
  const response = await page.request.get(`${E2E_ORIGIN}/api/assistant`, {
    headers: { origin: E2E_ORIGIN },
  });
  return (await response.json()) as AssistantSnapshot;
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
  await postToService(page, '/assistant/window-assistant', { folders: [SHOP], windowId: 'w1' });
  await postToService(page, '/assistant/talk', { action: 'tap' });
  await postToService(page, '/assistant/simulate', {
    kind: 'say',
    text: 'conta uma história',
    durationMs: 300,
  });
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
