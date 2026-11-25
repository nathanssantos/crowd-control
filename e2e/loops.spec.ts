import { expect, test } from '@playwright/test';
import { signInWithProject } from './support.ts';

const LOOP_NAME = 'Supplier form';
const LOOP_LINK = /epic-9.*Supplier form/;

test('the loops of a project are listed and one opens as a flow', async ({ page }) => {
  await signInWithProject(page);
  await page.getByRole('button', { name: 'Opções de Loja' }).click();
  await page.getByRole('menuitem', { name: 'Loops' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Loops de Loja' })).toBeVisible();
  const loop = page.getByRole('link', { name: LOOP_LINK });
  await expect(loop).not.toContainText('—');
  await expect(loop).toContainText('Pausado');
  await loop.click();

  await expect(page.getByRole('heading', { level: 1, name: LOOP_NAME })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Relatório de entrega' })).toHaveAttribute(
    'href',
    'https://example.test/reports/epic-9',
  );
  const questions = page.getByRole('region', { name: 'Perguntas abertas' });
  await expect(questions).toContainText('Which centre?');
  await expect(questions).not.toContainText('Old one');

  await expect(page.getByRole('button', { name: '1 · Survey, concluído' })).toBeVisible();
  await expect(page.getByRole('button', { name: '2 · API, rodando' })).toBeVisible();
  await expect(page.getByRole('button', { name: '3 · Screen, pode começar' })).toBeVisible();
  await expect(page.getByRole('button', { name: '4 · Docs, pendente' })).toBeVisible();
  await expect(page.getByRole('button', { name: '5 · Orphan, bloqueado' })).toBeVisible();
});

test('the same loop reads as a list, with what each item waits for', async ({ page }) => {
  await signInWithProject(page);
  await page.getByRole('button', { name: 'Opções de Loja' }).click();
  await page.getByRole('menuitem', { name: 'Loops' }).click();
  await page.getByRole('link', { name: LOOP_LINK }).click();

  await page.getByRole('radio', { name: 'Lista' }).click();
  const list = page.getByRole('list', { name: 'Itens do loop' });
  await expect(list.getByRole('listitem').filter({ hasText: /^4 · Docs/ })).toContainText(
    'Depende de: 2 · API, 3 · Screen',
  );
  await expect(list.getByRole('listitem').filter({ hasText: /^5 · Orphan/ })).toContainText(
    'depende do item 99, que não existe',
  );
  await expect(list.getByRole('listitem').filter({ hasText: /^3 · Screen/ })).toContainText(
    'Pode começar',
  );
});

test('an item and then the whole loop are given as done from the panel', async ({ page }) => {
  await signInWithProject(page);
  await page.getByRole('button', { name: 'Opções de Loja' }).click();
  await page.getByRole('menuitem', { name: 'Loops' }).click();
  await page.getByRole('link', { name: /to-close.*Loop to close/ }).click();

  await page.getByRole('button', { name: '2 · Second step, pode começar' }).click();
  await page.getByRole('button', { name: 'Marcar como concluído' }).click();
  await expect(page.getByRole('button', { name: '2 · Second step, concluído' })).toBeVisible();

  await page.getByRole('button', { name: 'Concluir o loop' }).click();
  await page
    .getByRole('dialog', { name: 'Concluir o loop' })
    .getByRole('button', { name: 'Concluir', exact: true })
    .click();
  await expect(page.getByRole('button', { name: 'Reabrir o loop' })).toBeVisible();

  await page.getByRole('link', { name: 'Todos os loops' }).click();
  await expect(page.getByRole('link', { name: /to-close.*Loop to close/ })).toBeHidden();
  await page.getByLabel('Mostrar concluídos').click();
  await expect(page.getByRole('link', { name: /to-close.*Loop to close/ })).toContainText(
    'Concluído',
  );
});

test('a stopped loop is given another mode, paused with a question and resumed from the panel', async ({
  page,
}) => {
  await signInWithProject(page);
  await page.getByRole('button', { name: 'Opções de Loja' }).click();
  await page.getByRole('menuitem', { name: 'Loops' }).click();
  await page.getByRole('link', { name: /to-steer — Loop to steer/ }).click();

  await page.getByRole('button', { name: 'Modo · equilibrado' }).click();
  await page.getByRole('menuitemradio', { name: /econômico/ }).click();
  await expect(page.getByRole('button', { name: 'Modo · econômico' })).toBeVisible();
  await expect(page.getByText('até 1 em desenvolvimento')).toBeVisible();

  await page.getByRole('button', { name: 'Pausar o loop' }).click();
  const pausing = page.getByRole('dialog', { name: 'Pausar o loop' });
  await pausing.getByRole('textbox', { name: 'O que o loop espera?' }).fill('Which tax rule?');
  await pausing.getByRole('button', { name: 'Pausar o loop' }).click();
  await expect(page.getByRole('region', { name: 'Perguntas abertas' })).toContainText(
    'Which tax rule?',
  );

  await page.getByRole('button', { name: 'Retomar o loop' }).click();
  await page.getByRole('button', { name: 'Retomar e pedir ao agente' }).click();
  const request = page.getByRole('dialog', { name: 'Novo pedido' });
  await expect(request.getByLabel('Pedido', { exact: true })).toHaveValue(
    '/workflow-loop resume o loop to-steer',
  );
  await request.getByRole('button', { name: 'Fechar' }).click();
  await expect(page.getByRole('button', { name: 'Retomar o loop' })).toBeHidden();
});
