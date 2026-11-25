import { expect, test } from '@playwright/test';
import { sendRequest, signInWithProject } from './support.ts';

test('interrupting a working session stops the turn and shows it as interrupted', async ({
  page,
}) => {
  await signInWithProject(page);
  await sendRequest(page, 'Work slowly on this', { parallel: true });

  const interrupt = page.getByRole('button', { name: 'Interromper' });
  await expect(interrupt).toBeVisible();
  await interrupt.click();

  await expect(page.getByText('Interrompido').first()).toBeVisible();
  await expect(interrupt).toBeHidden();
});
