import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { E2E_HOME, E2E_PROJECT_NAME, E2E_PROJECTS, E2E_SERVICE_LOG } from '../playwright.config.ts';
import {
  removeFakeAnswers,
  openInsideAnEditor,
  openProjectScreen,
  signInWithProject,
} from './support.ts';

const SECRET = 'e2e-typed-secret-90be17';
const KEY_FILE = join(E2E_PROJECTS, E2E_PROJECT_NAME, '.env.local');

async function openSetup(page: Page): Promise<void> {
  await signInWithProject(page);
  await openProjectScreen(page, 'Configuração do projeto');
  await expect(page.getByRole('heading', { level: 1, name: 'Configuração de Loja' })).toBeVisible();
}

async function openStep(page: Page, name: string): Promise<void> {
  const head = page
    .getByRole('region', { name, exact: true })
    .getByRole('button', { name: new RegExp(`^${name}`) });
  if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click();
}

function filesUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

function filesHolding(text: string, directory: string): string[] {
  return filesUnder(directory).filter((file) => readFileSync(file).includes(text));
}

test('the setup of a project says what is missing, step by step', async ({ page }) => {
  await openSetup(page);
  await openStep(page, 'Ferramentas');
  const required = page.getByRole('region', { name: 'Falta para trabalhar' });
  await expect(required.getByRole('listitem').filter({ hasText: 'java 21' })).toContainText(
    'install JDK 21 and point JAVA_HOME at it',
  );
  await expect(
    page
      .getByRole('region', { name: 'Opcional' })
      .getByRole('listitem')
      .filter({ hasText: 'docker' }),
  ).toContainText('open Docker Desktop');
  await expect(page.getByRole('button', { name: 'Resolver com o agente' })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: /Terminal/ })).toHaveCount(0);
});

test('in a browser of its own, a fix shows where and what to run, copies it, and checks again', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openSetup(page);
  await openStep(page, 'Ferramentas');
  await page.getByRole('button', { name: 'Abrir no terminal: gh' }).click();
  const yours = page.getByRole('region', { name: 'Rode o comando num terminal' });
  await expect(yours).toContainText(join(E2E_PROJECTS, E2E_PROJECT_NAME));
  await expect(yours.locator('pre')).toHaveText('gh auth login');
  await yours.getByRole('button', { name: 'Copiar comando' }).click();
  await expect(yours.getByText('Comando copiado.')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('gh auth login');

  const checkedAgain = page.waitForResponse(
    (response) => response.url().endsWith('/setup-check') && response.ok(),
  );
  await yours.getByRole('button', { name: 'Conferir' }).click();
  await checkedAgain;
  await yours.getByRole('button', { name: 'Fechar' }).click();
  await expect(yours).toBeHidden();
});

test('inside the editor, a fix posts only the id of the opening to the window around it', async ({
  page,
}) => {
  await signInWithProject(page);
  const workspace = (await (await page.request.get('/api/workspace')).json()) as {
    projects: Record<string, { name: string }>;
  };
  const [projectId] = Object.entries(workspace.projects).find(
    ([, project]) => project.name === 'Loja',
  ) ?? [''];
  const editor = await openInsideAnEditor(page, `/projects/${projectId}/setup`);
  try {
    const tools = editor.screen
      .getByRole('region', { name: 'Ferramentas', exact: true })
      .getByRole('button', { name: /^Ferramentas/ });
    await expect(tools).not.toContainText('Não conferido');
    if ((await tools.getAttribute('aria-expanded')) !== 'true') await tools.click();
    await editor.screen.getByRole('button', { name: 'Abrir no terminal: gh' }).click();
    const sent = editor.screen.getByRole('region', { name: 'Terminal aberto no VS Code' });
    await expect(sent).toBeVisible();
    await expect(sent).not.toContainText('gh auth login');
    const messages = await editor.messages();
    expect(messages).toEqual([
      { type: 'crowd-control:open-terminal', terminalId: expect.any(String) },
    ]);
    const [{ terminalId }] = messages as [{ terminalId: string }];
    const fetched = (await (await page.request.get(`/api/terminals/${terminalId}`)).json()) as {
      command: string;
    };
    expect(fetched.command).toBe('gh auth login');
    expect(JSON.stringify(messages)).not.toContain('gh auth login');
  } finally {
    await removeFakeAnswers(page);
  }
});

test('a key typed on the screen reaches only the key file of the project', async ({ page }) => {
  await openSetup(page);
  await openStep(page, 'Chaves');
  const field = page.getByLabel('Valor de BOARD_API_TOKEN');
  await expect(field).toHaveAttribute('type', 'password');
  await field.fill(SECRET);
  await page.getByRole('button', { name: 'Gravar BOARD_API_TOKEN' }).click();
  await expect(page.getByText('BOARD_API_TOKEN gravada.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Trocar BOARD_API_TOKEN' })).toBeVisible();

  expect(readFileSync(KEY_FILE, 'utf8')).toBe(
    `GITHUB_TOKEN=from-before\nBOARD_API_TOKEN=${SECRET}\n`,
  );
  expect(statSync(KEY_FILE).mode & 0o777).toBe(0o600);

  expect(filesHolding(SECRET, E2E_PROJECTS)).toEqual([KEY_FILE]);
  expect(filesHolding('BOARD_API_TOKEN', E2E_HOME).length).toBeGreaterThan(0);
  expect(filesHolding(SECRET, E2E_HOME)).toEqual([]);
  expect(readFileSync(E2E_SERVICE_LOG, 'utf8')).not.toContain(SECRET);
  expect(await page.content()).not.toContain(SECRET);
  const kept = await page.evaluate(() =>
    JSON.stringify([
      Object.entries(localStorage),
      Object.entries(sessionStorage),
      history.state,
      location.href,
    ]),
  );
  expect(kept).not.toContain(SECRET);
  expect(await (await page.request.get('/api/workspace')).text()).not.toContain(SECRET);
});

test('the connections say what each source answered and lead to the missing key', async ({
  page,
}) => {
  await openSetup(page);
  await page.getByRole('tab', { name: 'Conexões' }).click();
  await page.getByRole('button', { name: 'Conferir agora' }).click();
  const list = page.getByRole('list', { name: 'Conexões do projeto' });
  const row = (source: string) => list.getByRole('listitem').filter({ hasText: source });
  await expect(row('Revisões')).toContainText('Respondeu');
  await expect(row('Tarefas')).toContainText('Respondeu');
  await expect(row('Horas')).toContainText('Não configurada');
  await expect(row('Desenho')).toContainText('Falta a chave DESIGN_API_KEY.');

  await row('Desenho').getByRole('button', { name: 'Gravar DESIGN_API_KEY' }).click();
  await expect(page.getByLabel('Valor de DESIGN_API_KEY')).toBeFocused();
  await page.getByLabel('Valor de DESIGN_API_KEY').fill('design-key');
  await page.keyboard.press('Enter');
  await expect(page.getByText('DESIGN_API_KEY gravada.')).toBeVisible();

  await page.getByRole('tab', { name: 'Conexões' }).click();
  await page.getByRole('button', { name: 'Conferir agora' }).click();
  await expect(row('Desenho')).toContainText('Respondeu');
});

test('who the person is goes to the machine configuration of the project', async ({ page }) => {
  await openSetup(page);
  await openStep(page, 'Quem é você');
  await page.getByLabel('Usuário no github').fill('person');
  await page.getByLabel('E-mails dos seus commits').fill('person@company.test');
  await page.getByRole('button', { name: 'Gravar identidade' }).click();
  await expect(page.getByText('Identidade gravada.')).toBeVisible();
  const overlay = readFileSync(
    join(E2E_PROJECTS, E2E_PROJECT_NAME, '.claude', 'projeto.local.json'),
    'utf8',
  );
  expect(JSON.parse(overlay)).toEqual({
    me: { github: 'person' },
    my_emails: ['person@company.test'],
  });
});
