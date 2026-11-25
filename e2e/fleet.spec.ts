import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { E2E_ORIGIN, E2E_PROJECT_NAME, E2E_PROJECTS } from '../playwright.config.ts';
import { sendRequest, signInWithProject } from './support.ts';

const OTHER_PROJECT = 'estoque';

interface Workspace {
  sessions: Record<string, { state: string; runningAgentIds: string[] }>;
  requests: Record<string, { text: string; state: string }>;
}

async function workspaceOf(page: Page): Promise<Workspace> {
  return (await (await page.request.get('/api/workspace')).json()) as Workspace;
}

async function command(page: Page, path: string, data: unknown): Promise<unknown> {
  const response = await page.request.post(path, { data, headers: { origin: E2E_ORIGIN } });
  expect(response.ok()).toBe(true);
  return response.json();
}

async function runningNow(page: Page): Promise<number> {
  const { sessions } = await workspaceOf(page);
  return Object.values(sessions).reduce(
    (total, session) =>
      total + (session.state === 'working' ? 1 : 0) + session.runningAgentIds.length,
    0,
  );
}

async function interrupt(page: Page, sessionId: string): Promise<void> {
  const response = await page.request.post(`/api/sessions/${sessionId}/interrupt`, {
    headers: { origin: E2E_ORIGIN },
  });
  expect(response.ok()).toBe(true);
}

function sessionOf(page: Page): string {
  return decodeURIComponent(page.url().split('/sessions/')[1] ?? '');
}

test('with the machine full a request waits in line and starts on its own', async ({ page }) => {
  await signInWithProject(page);
  await command(page, '/api/settings', { maxAgentsAtOnce: (await runningNow(page)) + 1 });
  try {
    await sendRequest(page, 'Work slowly on the cart', { parallel: true });
    const first = sessionOf(page);
    await expect(page.getByRole('button', { name: 'Interromper' })).toBeVisible();

    await sendRequest(page, 'Then count the stock', { parallel: true });
    await expect(page.getByText('Na fila da máquina')).toBeVisible();
    const second = sessionOf(page);
    await expect(page.getByRole('button', { name: 'Interromper' })).toBeHidden();

    await page.getByRole('link', { name: 'Início' }).click();
    const line = page.getByRole('list', { name: 'Pedidos na fila' });
    await expect(line).toContainText('Then count the stock');
    await expect(page.getByRole('region', { name: 'Todos os projetos' })).toContainText(
      '1 na fila',
    );

    await interrupt(page, first);
    await expect(line).toBeHidden();
    await page.goto(`/sessions/${second}`);
    await expect(page.getByText(/I received 0 image\(s\)/)).toBeVisible();
    await expect(page.getByText('Na fila da máquina')).toBeHidden();
  } finally {
    await command(page, '/api/settings', { maxAgentsAtOnce: null });
  }
});

test('a request taken out of the line never starts', async ({ page }) => {
  await signInWithProject(page);
  await command(page, '/api/settings', { maxAgentsAtOnce: (await runningNow(page)) + 1 });
  try {
    await sendRequest(page, 'Work slowly again', { parallel: true });
    const first = sessionOf(page);
    await sendRequest(page, 'Never do this', { parallel: true });
    await page.getByRole('button', { name: 'Tirar da fila: Never do this' }).click();
    await expect(page.getByText('Na fila da máquina')).toBeHidden();
    await interrupt(page, first);
    await expect.poll(async () => (await workspaceOf(page)).sessions[first]?.state).toBe('idle');
    const removed = Object.values((await workspaceOf(page)).requests).find(
      (request) => request.text === 'Never do this',
    );
    expect(removed?.state).toBe('cancelled');
    await expect(page.getByText('Never do this').first()).toBeVisible();
    await expect(page.getByText(/I received/)).toBeHidden();
  } finally {
    await command(page, '/api/settings', { maxAgentsAtOnce: null });
  }
});

test('heavy commands of two projects run one after the other, and the panel shows who holds the machine', async ({
  page,
}) => {
  const declaration = JSON.stringify({
    heavyWork: [{ label: 'Gate', command: 'shop-gate' }],
  });
  const files = [E2E_PROJECT_NAME, OTHER_PROJECT].map((name) => {
    const directory = join(E2E_PROJECTS, name, '.claude');
    mkdirSync(directory, { recursive: true });
    return join(directory, 'crowd-control.json');
  });
  for (const file of files) writeFileSync(file, declaration);
  await signInWithProject(page);
  await sendRequest(page, 'Please run the gate slowly', { parallel: true });
  const first = sessionOf(page);
  await expect(page.getByText('The gate runs.')).toBeVisible();
  const { project } = (await command(page, '/api/projects', {
    path: join(E2E_PROJECTS, OTHER_PROJECT),
    name: 'Estoque',
  })) as { project: { id: string } };
  try {
    const { sessionId: second } = (await command(page, '/api/requests', {
      projectId: project.id,
      text: 'Please run the gate',
      target: { kind: 'new' },
    })) as { sessionId: string };
    await page.goto(`/sessions/${second}`);
    await expect(page.getByText('Gate espera a vez na máquina.')).toBeVisible();
    await expect(page.getByText(/Quem segura agora: Gate \(Loja\)/)).toBeVisible();
    await expect(page.getByText('The gate runs.')).toBeHidden();

    await page.getByRole('link', { name: 'Início' }).click();
    const heavy = page.getByRole('list', { name: 'Trabalho pesado' }).getByRole('listitem');
    await expect(heavy.first()).toContainText('Rodando');
    await expect(heavy.nth(1)).toContainText('espera Gate (Loja)');

    await interrupt(page, first);
    await page.goto(`/sessions/${second}`);
    await expect(page.getByText('The gate is green.')).toBeVisible();
    await expect(page.getByText('Gate espera a vez na máquina.')).toBeHidden();
  } finally {
    for (const file of files) rmSync(file);
    await page.request.delete(`/api/projects/${project.id}`, { headers: { origin: E2E_ORIGIN } });
  }
});
