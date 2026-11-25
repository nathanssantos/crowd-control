import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { E2E_HOME, E2E_ORIGIN, E2E_PROJECT_NAME, E2E_PROJECTS } from '../playwright.config.ts';

export const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

function installationToken(): string {
  return readFileSync(join(E2E_HOME, 'token'), 'utf8').trim();
}

export async function signIn(page: Page): Promise<void> {
  await page.goto(`/auth?token=${installationToken()}`);
}

export async function signInWithProject(page: Page): Promise<void> {
  await signIn(page);
  const response = await page.request.post('/api/projects', {
    data: { path: join(E2E_PROJECTS, E2E_PROJECT_NAME), name: 'Loja' },
    headers: { origin: E2E_ORIGIN },
  });
  expect(response.ok()).toBe(true);
  await page.reload();
}

export interface RequestOptions {
  parallel?: boolean;
}

export async function sendRequest(
  page: Page,
  text: string,
  options: RequestOptions = {},
): Promise<void> {
  await page
    .getByRole('button', { name: /^Novo pedido/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'Novo pedido' });
  await dialog.getByLabel('Pedido', { exact: true }).fill(text);
  if (options.parallel) await dialog.getByRole('radio', { name: /Sessão nova/ }).click();
  await dialog.getByRole('button', { name: 'Enviar' }).click();
  await expect(page).toHaveURL(/\/sessions\//);
}

export async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

export async function pendingCount(page: Page): Promise<number> {
  const response = await page.request.get('/api/workspace');
  const workspace = (await response.json()) as {
    attention: Record<string, unknown>;
    pendings: Record<string, unknown[]>;
  };
  const fromSources = Object.values(workspace.pendings).reduce((sum, list) => sum + list.length, 0);
  return Object.keys(workspace.attention).length + fromSources;
}
