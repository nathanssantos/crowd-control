import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type FrameLocator, type Page } from '@playwright/test';
import { E2E_HOME, E2E_ORIGIN, E2E_PROJECT_NAME, E2E_PROJECTS } from '../playwright.config.ts';

export const PROJECT = 'Loja';
const EMBEDDING_PAGE = '/embedding-editor';

function installationToken(): string {
  return readFileSync(join(E2E_HOME, 'token'), 'utf8').trim();
}

export async function signIn(page: Page): Promise<void> {
  await page.goto(`/auth?token=${installationToken()}`);
}

export async function signInWithProject(page: Page): Promise<void> {
  await signIn(page);
  const response = await page.request.post('/api/projects', {
    data: { path: join(E2E_PROJECTS, E2E_PROJECT_NAME), name: PROJECT },
    headers: { origin: E2E_ORIGIN },
  });
  expect(response.ok()).toBe(true);
  await page.goto('/');
}

export async function openProjectScreen(page: Page, screen: string, project = PROJECT) {
  await page.goto('/');
  await page
    .getByRole('region', { name: project, exact: true })
    .getByRole('link', { name: screen, exact: true })
    .click();
}

export async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

export interface EditorWindow {
  screen: FrameLocator;
  messages: () => Promise<unknown[]>;
}

export async function openInsideAnEditor(page: Page, path: string): Promise<EditorWindow> {
  await page.route(`${E2E_ORIGIN}${EMBEDDING_PAGE}`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html><body style="margin:0">
<script>window.received = []; window.addEventListener('message', (event) => window.received.push(event.data));</script>
<iframe title="screen" src="${path}" style="width:100vw;height:100vh;border:0"></iframe>
</body></html>`,
    }),
  );
  await page.goto(EMBEDDING_PAGE);
  return {
    screen: page.frameLocator('iframe[title="screen"]'),
    messages: () => page.evaluate(() => (window as unknown as { received: unknown[] }).received),
  };
}

export async function removeFakeAnswers(page: Page): Promise<void> {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
}

export async function openTerminalsWithoutTheService(page: Page): Promise<void> {
  await page.route(`${E2E_ORIGIN}/api/terminals`, (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({
          json: {
            terminalId: 'opening-for-the-scan',
            command: 'gh auth login',
            directory: join(E2E_PROJECTS, E2E_PROJECT_NAME),
          },
        })
      : route.fallback(),
  );
}
