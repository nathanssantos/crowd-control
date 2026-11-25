import { expect, test } from '@playwright/test';
import { expectNoHorizontalScroll, signInWithProject } from './support.ts';

test('on a phone the whole request flow works by touch, without sideways scroll', async ({
  page,
}) => {
  await signInWithProject(page);
  await expectNoHorizontalScroll(page);

  await page
    .getByRole('button', { name: /^Novo pedido/ })
    .first()
    .tap();
  const dialog = page.getByRole('dialog', { name: 'Novo pedido' });
  await dialog.getByLabel('Pedido', { exact: true }).fill('Termina isso aqui');
  await dialog.getByRole('radio', { name: /Sessão nova/ }).tap();
  await dialog.getByRole('button', { name: 'Enviar' }).tap();
  await expect(page).toHaveURL(/\/sessions\//);
  await expectNoHorizontalScroll(page);

  await page.getByRole('button', { name: 'Permitir', exact: true }).tap();
  await page.getByRole('radio', { name: /2 hours/ }).tap();
  await page.getByRole('button', { name: 'Responder', exact: true }).tap();
  await expect(page.getByText('Done. The write was allowed and I will log 2 hours.')).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('on a phone the projects are reached through the menu', async ({ page }) => {
  await signInWithProject(page);
  await page.getByRole('button', { name: 'Abrir o menu' }).tap();
  await expect(page.getByRole('dialog', { name: 'Crowd Control' })).toContainText('Loja');
});

test('on a phone the setup of a project and of the machine fit the screen', async ({ page }) => {
  await signInWithProject(page);
  await page.getByRole('button', { name: 'Abrir o menu' }).tap();
  await page.getByRole('button', { name: 'Opções de Loja' }).tap();
  await page.getByRole('menuitem', { name: 'Configuração' }).tap();
  await expect(page.getByRole('heading', { level: 1, name: 'Configuração de Loja' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Abrir no terminal: gh' })).toBeVisible();
  await expectNoHorizontalScroll(page);
  await page.getByRole('button', { name: 'Abrir no terminal: gh' }).tap();
  await expect(page.getByText('fake sign in').first()).toBeVisible();
  await expectNoHorizontalScroll(page);
  await page.getByRole('button', { name: 'Fechar o terminal' }).tap();

  await page.getByRole('button', { name: 'Configurações' }).tap();
  await page.getByRole('link', { name: 'Configuração da máquina' }).tap();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Configuração desta máquina' }),
  ).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('on a phone a card opens and moves by touch, without sideways scroll', async ({ page }) => {
  await signInWithProject(page);
  await page.getByRole('button', { name: 'Abrir o menu' }).tap();
  await page.getByRole('link', { name: 'Tarefas' }).tap();
  await page.getByRole('button', { name: 'Atualizar tarefas de Loja' }).tap();
  await page.getByRole('link', { name: 'Supplier screen' }).tap();
  await expect(page.getByRole('heading', { level: 1, name: 'Supplier screen' })).toBeVisible();
  await expectNoHorizontalScroll(page);

  await page.getByRole('button', { name: 'Mover para…' }).tap();
  const dialog = page.getByRole('dialog', { name: 'Mover SHOP-3' });
  await dialog.getByRole('radio', { name: 'backlog' }).tap();
  await expect(dialog.getByRole('button', { name: 'Mover para backlog' })).toBeEnabled();
  await expectNoHorizontalScroll(page);
  await dialog.getByRole('button', { name: 'Cancelar' }).tap();
  await expect(dialog).toBeHidden();
});
