import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { E2E_ORIGIN, E2E_PROJECTS } from '../playwright.config.ts';
import { signIn } from './support.ts';

const WORKSHOP = join(E2E_PROJECTS, 'oficina');
const ADAPTER = join(WORKSHOP, '.claude', 'projeto.json');
const SETUP_SKILL = join(import.meta.dirname, '..', 'apps', 'daemon', 'fixtures', 'setup-project');

let registeredId: string | null = null;

test.afterEach(async ({ page }) => {
  if (registeredId === null) return;
  await page.request.delete(`/api/projects/${registeredId}`, { headers: { origin: E2E_ORIGIN } });
  registeredId = null;
});

test('a new project gets its adapter from the schema, and the file is shown before it is written', async ({
  page,
}) => {
  rmSync(ADAPTER, { force: true });
  mkdirSync(join(WORKSHOP, '.claude', 'skills'), { recursive: true });
  cpSync(SETUP_SKILL, join(WORKSHOP, '.claude', 'skills', 'setup-project'), { recursive: true });
  await signIn(page);
  const registered = await page.request.post('/api/projects', {
    data: { path: WORKSHOP, name: 'Oficina' },
    headers: { origin: E2E_ORIGIN },
  });
  expect(registered.ok()).toBe(true);
  registeredId = ((await registered.json()) as { project: { id: string } }).project.id;
  await page.reload();

  await page.getByRole('button', { name: 'Opções de Oficina' }).click();
  await page.getByRole('menuitem', { name: 'Configuração' }).click();
  const section = page.getByRole('region', { name: 'Adaptador do time' });
  await expect(section).toContainText('ainda não tem o .claude/projeto.json');
  await section.getByRole('link', { name: 'Criar o adaptador' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Adaptador de Oficina' })).toBeVisible();

  await page.getByRole('textbox', { name: 'Projeto (obrigatório)' }).fill('oficina');
  await page.getByRole('button', { name: 'Próximo' }).click();
  await page.getByRole('combobox', { name: 'Serviço (obrigatório)' }).click();
  await page.getByRole('option', { name: 'gitlab' }).click();
  await page.getByRole('textbox', { name: /Repositórios/ }).fill('oficina/web\noficina/api');
  await page.getByRole('button', { name: /Conferir e gravar/ }).click();

  const preview = page.getByRole('region', { name: 'O arquivo que vai ser gravado' });
  await expect(preview).toContainText('"provider": "gitlab"');
  await expect(preview).not.toContainText('"tasks"');
  expect(existsSync(ADAPTER)).toBe(false);

  await page.getByRole('button', { name: 'Gravar o adaptador' }).click();
  const confirm = page.getByRole('dialog', { name: 'Gravar o adaptador' });
  await expect(confirm).toContainText('O arquivo é versionado');
  await confirm.getByRole('button', { name: 'Gravar', exact: true }).click();
  await expect(page.getByText('.claude/projeto.json gravado.')).toBeVisible();
  expect(JSON.parse(readFileSync(ADAPTER, 'utf8'))).toEqual({
    project: 'oficina',
    code: { provider: 'gitlab', repositories: ['oficina/web', 'oficina/api'] },
  });

  await page.getByRole('link', { name: 'Configuração do projeto' }).click();
  await expect(section.getByRole('link', { name: 'Editar o adaptador' })).toBeVisible();
});
