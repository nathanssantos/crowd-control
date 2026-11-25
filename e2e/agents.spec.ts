import { expect, test } from '@playwright/test';
import { sendRequest, signInWithProject } from './support.ts';

const REVIEW_REQUEST = 'Review this change with reviewers';
const POINTER_OF_THE_ENGINE = 'report was delivered to you';
const QUESTION_THAT_HOLDS_THE_TURN =
  'The first reviewer failed the change. Wait for the second one?';

test('the agents tab lists who still runs first and shows the report each agent handed back', async ({
  page,
}) => {
  await signInWithProject(page);
  await sendRequest(page, REVIEW_REQUEST, { parallel: true });
  await expect(page.getByText(QUESTION_THAT_HOLDS_THE_TURN)).toBeVisible();

  await page.getByRole('tab', { name: 'Agentes' }).click();
  const panel = page.getByRole('tabpanel', { name: 'Agentes' });
  const agents = panel.getByRole('listitem');
  await expect(agents).toHaveCount(2);
  await expect(agents.nth(0)).toContainText('lessons');
  await expect(agents.nth(0)).toContainText('Rodando');
  await expect(agents.nth(0)).toContainText('sem tempo medido ainda');
  await expect(agents.nth(1)).toContainText('correctness');
  await expect(agents.nth(1)).toContainText('Concluído');

  await expect(agents.nth(1)).toContainText('Verdict: failed.');
  await expect(panel).not.toContainText(POINTER_OF_THE_ENGINE);
  await expect(panel).not.toContainText('SubagentHandback');

  await expect(agents.nth(0)).toContainText('general-purpose');
  await expect(agents.nth(0)).toContainText('low');
  await expect(page.getByRole('main')).not.toContainText('não informado');

  await agents.nth(1).getByRole('button', { name: 'Ver o relatório' }).click();
  const report = page.getByRole('dialog', { name: /correctness/ });
  await expect(report).toContainText('Fix both and run the tests again.');
  await report.getByRole('button', { name: 'Fechar' }).click();
  await expect(agents.nth(1).getByRole('button', { name: 'Ver o relatório' })).toBeFocused();

  await page.getByRole('radio', { name: /^Wait/ }).click();
  await page.getByRole('button', { name: 'Responder', exact: true }).click();
  await expect(page.getByText('Both reviewers are done.')).toBeVisible();
  await expect(agents.filter({ hasText: 'Rodando' })).toHaveCount(0);
  await expect(agents.nth(0)).toContainText('lessons');
  await expect(agents.nth(0)).toContainText('No lesson was broken.');
});
