import { expect, test } from '@playwright/test';
import { sendRequest, signInWithProject } from './support.ts';

test('a loop that finishes in a session shows a completion card in the conversation, with its report', async ({
  page,
}) => {
  await signInWithProject(page);
  await sendRequest(page, 'Everything is delivered: finish the loop', { parallel: true });
  await expect(page.getByText('The loop is finished.')).toBeVisible();

  const card = page
    .getByRole('region', { name: 'Conversa' })
    .getByRole('group', { name: 'Loop concluído: to-finish — Loop about to finish' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('2 itens concluídos');
  await expect(card).toContainText('1 descartado');
  await expect(card).toContainText('levou');
  await expect(card.getByRole('link', { name: 'Abrir o relatório' })).toHaveAttribute(
    'href',
    'https://example.test/reports/to-finish',
  );
  await card.getByRole('link', { name: 'Ver o loop' }).click();
  await expect(page).toHaveURL(/\/loops\/to-finish$/);
});
