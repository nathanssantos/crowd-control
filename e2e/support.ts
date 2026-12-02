import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Browser, expect, type FrameLocator, type Locator, type Page } from '@playwright/test';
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

function framedBy(path: string, embedderOrigin: string): string {
  const framed = new URL(path, embedderOrigin);
  framed.searchParams.set('embedder', embedderOrigin);
  return `${framed.pathname}${framed.search}`;
}

export async function openInsideAnEditor(page: Page, path: string): Promise<EditorWindow> {
  await page.route(`${E2E_ORIGIN}${EMBEDDING_PAGE}`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html><body style="margin:0">
<script>window.received = []; window.addEventListener('message', (event) => window.received.push(event.data));</script>
<iframe title="screen" src="${framedBy(path, E2E_ORIGIN)}" style="width:100vw;height:100vh;border:0"></iframe>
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

export async function postToService(page: Page, path: string, data: unknown): Promise<void> {
  const response = await page.request.post(`${E2E_ORIGIN}/api${path}`, {
    headers: { origin: E2E_ORIGIN },
    data,
  });
  expect(response.ok(), `${path}: ${String(response.status())}`).toBe(true);
}

export async function waitUntilAnimationsEnd(
  root: Locator,
  { except = [] }: { except?: readonly string[] } = {},
): Promise<void> {
  await expect
    .poll(() =>
      root.evaluate(
        (element, ignoredNames) =>
          element.ownerDocument
            .getAnimations()
            .filter(
              (animation) =>
                animation.playState === 'running' &&
                animation.effect?.getComputedTiming().endTime !== Number.POSITIVE_INFINITY &&
                !(
                  animation instanceof CSSAnimation &&
                  ignoredNames.includes(animation.animationName)
                ),
            ).length,
        [...except],
      ),
    )
    .toBe(0);
}

export interface Pixels {
  width: number;
  height: number;
  data: Uint8Array;
}

const BYTES_PER_ENCODED_CHUNK = 0x8000;

export async function pixelsOf(page: Page, png: Buffer): Promise<Pixels> {
  const decoded = await page.evaluate(
    async ({ shot, chunk }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${shot}`;
      await image.decode();
      const painter = document.createElement('canvas');
      painter.width = image.width;
      painter.height = image.height;
      const context = painter.getContext('2d');
      if (context === null) throw new Error('no 2d context');
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, image.width, image.height);
      let binary = '';
      for (let index = 0; index < data.length; index += chunk) {
        binary += String.fromCharCode(...data.subarray(index, index + chunk));
      }
      return { width: image.width, height: image.height, rgba: btoa(binary) };
    },
    { shot: png.toString('base64'), chunk: BYTES_PER_ENCODED_CHUNK },
  );
  return {
    width: decoded.width,
    height: decoded.height,
    data: Buffer.from(decoded.rgba, 'base64'),
  };
}

const HELD_REQUEST_MS = 10000;
const DEFAULT_REQUEST_DELAY_MS = 3000;

export async function holdRequestsForTheScriptedConversation(page: Page, name: string) {
  await signIn(page);
  await postToService(page, '/settings', {
    assistant: { name, projectRequestDelayMs: HELD_REQUEST_MS },
  });
  await postToService(page, '/assistant/conversation', {
    project: { sessionId: 'scripted-vscode' },
  });
}

export async function leaveTheScriptedConversation(browser: Browser): Promise<void> {
  const page = await browser.newPage();
  await signIn(page);
  await postToService(page, '/settings', {
    assistant: { projectRequestDelayMs: DEFAULT_REQUEST_DELAY_MS },
  });
  await postToService(page, '/assistant/conversation', { sessionId: null });
  await page.close();
}

export const WIDGET_BACKDROPS = { dark: '#0b0d12', light: '#f4f1ea' } as const;

export async function openTheWidgetOverABackdrop(
  page: Page,
  { theme, name }: { theme: keyof typeof WIDGET_BACKDROPS; name: string },
): Promise<FrameLocator> {
  await page.route(`${E2E_ORIGIN}/widget-backdrop`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html style="color-scheme:${theme}"><body style="margin:0;background:${WIDGET_BACKDROPS[theme]}">
<iframe title="widget" src="/assistant?surface=widget&theme=${theme}" style="width:100vw;height:100vh;border:0;background:transparent" allowtransparency="true"></iframe>
</body></html>`,
    }),
  );
  await page.goto('/widget-backdrop');
  const widget = page.frameLocator('iframe[title="widget"]');
  await expect(widget.getByRole('heading', { level: 1, name })).toBeAttached();
  return widget;
}
