import { expect, test } from '@playwright/test';
import {
  expectNoHorizontalScroll,
  removeFakeAnswers,
  openProjectScreen,
  openTerminalsWithoutTheService,
  signInWithProject,
} from './support.ts';

test('on a phone the list of screens fits, and its links are big enough to tap', async ({
  page,
}) => {
  await signInWithProject(page);
  await expectNoHorizontalScroll(page);
  const link = page.getByRole('link', { name: 'Contas do Claude' });
  expect((await link.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await link.tap();
  await expect(page.getByRole('heading', { level: 1, name: 'Contas do Claude' })).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('on a phone the setup of a project and its terminal steps fit the screen', async ({
  page,
}) => {
  await signInWithProject(page);
  await openProjectScreen(page, 'Configuração do projeto');
  await expect(page.getByRole('heading', { level: 1, name: 'Configuração de Loja' })).toBeVisible();
  const tools = page
    .getByRole('region', { name: 'Ferramentas', exact: true })
    .getByRole('button', { name: /^Ferramentas/ });
  await expect(tools).not.toContainText('Não conferido');
  if ((await tools.getAttribute('aria-expanded')) !== 'true') await tools.tap();
  await openTerminalsWithoutTheService(page);
  try {
    await page.getByRole('button', { name: 'Abrir no terminal: gh' }).tap();
    await expect(page.getByRole('region', { name: 'Rode o comando num terminal' })).toBeVisible();
    await expectNoHorizontalScroll(page);
    await page.getByRole('button', { name: 'Fechar' }).tap();
  } finally {
    await removeFakeAnswers(page);
  }
});

test('on a phone the machine, the settings and the loops fit the screen', async ({ page }) => {
  await signInWithProject(page);
  await page.goto('/setup');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Configuração desta máquina' }),
  ).toBeVisible();
  await expectNoHorizontalScroll(page);
  await page.goto('/settings');
  await expect(page.getByRole('heading', { level: 1, name: 'Configurações' })).toBeVisible();
  await expectNoHorizontalScroll(page);
  await openProjectScreen(page, 'Loops');
  await page.getByRole('link', { name: /epic-9.*Supplier form/ }).tap();
  await expect(page.getByRole('list', { name: 'Itens do loop' })).toBeVisible();
  await expectNoHorizontalScroll(page);
});
