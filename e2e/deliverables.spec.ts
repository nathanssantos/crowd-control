import { expect, test } from '@playwright/test';
import { sendRequest, signInWithProject } from './support.ts';

test('what the agent delivers shows as a card in the conversation, with a link, and in the deliverables tab', async ({
  page,
}) => {
  await signInWithProject(page);
  await sendRequest(page, 'Review this change with reviewers', { parallel: true });
  await page.getByRole('radio', { name: /^Wait/ }).click();
  await page.getByRole('button', { name: 'Responder', exact: true }).click();
  await expect(page.getByText('Both reviewers are done.')).toBeVisible();

  const conversation = page.getByRole('region', { name: 'Conversa' });
  const pageCard = conversation.getByRole('group', { name: 'Entregável: Review page' });
  await expect(pageCard).toContainText('Página');
  await expect(pageCard.getByRole('link', { name: 'Abrir Review page' })).toHaveAttribute(
    'href',
    'https://pages.test/review',
  );

  const fileCard = conversation.getByRole('group', { name: 'Entregável: Review report' });
  await expect(fileCard).toContainText('Arquivo');
  await expect(fileCard).toContainText('report.md');
  await expect(fileCard).toContainText('What each reviewer found.');
  const fileLink = fileCard.getByRole('link', { name: 'Abrir Review report' });
  const address = await fileLink.getAttribute('href');
  expect(address).toMatch(/^\/api\/deliverables\//);
  const served = await page.request.get(address ?? '');
  expect(served.ok()).toBe(true);
  expect(await served.text()).toContain('Both reviewers read the change.');

  await page.getByRole('tab', { name: 'Entregáveis' }).click();
  const listed = page.getByRole('tabpanel', { name: 'Entregáveis' }).getByRole('listitem');
  await expect(listed).toHaveCount(2);
  await expect(listed.filter({ hasText: 'Review report' })).toContainText('Arquivo');
});
