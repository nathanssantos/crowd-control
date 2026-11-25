import { expect, test } from '@playwright/test';
import { sendRequest, signInWithProject } from './support.ts';

test('the flow of a session shows the steps of the agent and the subagent it launched', async ({
  page,
}) => {
  await signInWithProject(page);
  await sendRequest(page, 'Pedido para ver o fluxo', { parallel: true });
  await expect(page.getByRole('button', { name: 'Permitir', exact: true })).toBeVisible();

  await page.getByRole('tab', { name: 'Fluxo' }).click();
  const flow = page.getByRole('tabpanel', { name: 'Fluxo' });
  await expect(flow.getByRole('button', { name: /^Leave the draft, / })).toBeVisible();
  await expect(
    flow.getByRole('button', { name: /^(checker|Check the review), concluído/ }),
  ).toBeVisible();

  await page.getByRole('tab', { name: 'Conversa' }).click();
  await expect(page.getByRole('button', { name: 'Permitir', exact: true })).toBeVisible();
});
