import { expect, type Page, test } from '@playwright/test';
import { E2E_ORIGIN } from '../playwright.config.ts';
import { signInWithProject } from './support.ts';

interface Opening {
  command: string;
  end: string | null;
  exitCode: number | null;
}

async function lastOpening(page: Page): Promise<Opening | undefined> {
  const response = await page.request.get('/api/terminals');
  const { openings } = (await response.json()) as { openings: Opening[] };
  return openings[0];
}

async function openSetup(page: Page): Promise<void> {
  await signInWithProject(page);
  await page.getByRole('button', { name: 'Opções de Loja' }).click();
  await page.getByRole('menuitem', { name: 'Configuração' }).click();
}

async function runSignIn(page: Page): Promise<void> {
  const tools = page.getByRole('region', { name: 'Ferramentas', exact: true });
  await expect(tools.getByRole('button', { name: 'Abrir no terminal: gh' })).toBeVisible();
  await tools.getByRole('button', { name: 'Abrir no terminal: gh' }).click();
  await expect(page.getByRole('tab', { name: 'Terminal' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByText('fake sign in (auth login). Code:').first()).toBeVisible();
}

test('a command the skill proposes runs in the terminal, with the keyboard, and is audited', async ({
  page,
}) => {
  await openSetup(page);
  await runSignIn(page);
  await page.keyboard.type('abcd');
  await page.keyboard.press('Enter');
  await expect(page.getByText('got 4 characters').first()).toBeVisible();
  await expect(page.getByText('Terminou sem erro')).toBeVisible();

  expect(await lastOpening(page)).toMatchObject({
    command: 'gh auth login',
    end: 'exited',
    exitCode: 0,
  });
  await page.getByRole('button', { name: 'Aberturas registradas' }).click();
  await expect(
    page.getByRole('list', { name: 'Aberturas registradas' }).getByRole('listitem').first(),
  ).toContainText('terminou com o código 0');
});

test('the keyboard leaves the terminal, and changing tabs does not end the command', async ({
  page,
}) => {
  await openSetup(page);
  await runSignIn(page);
  await page.keyboard.press('Tab');
  await page.keyboard.press('F6');
  await expect(page.getByRole('button', { name: 'Fechar o terminal' })).toBeFocused();
  await page.getByRole('tab', { name: 'Passos' }).click();
  await page.getByRole('tab', { name: 'Terminal' }).click();
  await expect(page.getByText('Rodando')).toBeVisible();
  expect((await lastOpening(page))?.end).toBeNull();
  await page.getByRole('button', { name: 'Fechar o terminal' }).click();
  await expect.poll(async () => (await lastOpening(page))?.end).toBe('panel_closed');
});

test('closing the panel ends the command', async ({ page, context }) => {
  await openSetup(page);
  await runSignIn(page);
  const other = await context.newPage();
  await other.goto('/');
  await page.close();
  await expect.poll(async () => (await lastOpening(other))?.end).toBe('panel_closed');
});

test('another site cannot reach a terminal, nor ask for one', async ({ page, context }) => {
  await openSetup(page);
  const refused = await page.request.post('/api/terminals', {
    data: { purpose: { kind: 'setup_fix', projectId: 'x', item: 'gh' } },
    headers: { origin: 'https://evil.example' },
  });
  expect(refused.status()).toBe(403);

  const elsewhere = await context.newPage();
  await elsewhere.route('http://evil.test/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>evil</title>' }),
  );
  await elsewhere.goto('http://evil.test/');
  const outcome = await elsewhere.evaluate(
    (origin) =>
      new Promise<string>((resolve) => {
        const socket = new WebSocket(
          `${origin.replace('http', 'ws')}/api/terminals/any/socket?columns=80&rows=24`,
        );
        socket.addEventListener('open', () => {
          resolve('open');
        });
        socket.addEventListener('error', () => {
          resolve('refused');
        });
      }),
    E2E_ORIGIN,
  );
  expect(outcome).toBe('refused');
});
