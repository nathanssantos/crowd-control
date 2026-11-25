import { expect, test } from '@playwright/test';
import { E2E_ORIGIN } from '../playwright.config.ts';
import { signInWithProject } from './support.ts';

test('the foot of the sidebar says which account is in use and how much of the plan it used', async ({
  page,
}) => {
  await signInWithProject(page);
  const checked = await page.request.post('/api/accounts/default/check', {
    headers: { origin: E2E_ORIGIN },
  });
  expect(checked.ok()).toBe(true);

  const footer = page.getByRole('button', { name: /^Conta em uso:/ });
  await expect(footer).toContainText('p•••@company.test');
  await expect(footer).toContainText('team');
  const session = footer.getByRole('progressbar', { name: 'Sessão de 5 h' });
  await expect(session).toHaveAttribute('aria-valuenow', '42');
  await expect(footer.getByRole('progressbar', { name: 'Semana', exact: true })).toHaveAttribute(
    'aria-valuenow',
    '18',
  );
  await expect(footer.getByRole('progressbar', { name: 'Semana (Opus)' })).toHaveAttribute(
    'aria-valuenow',
    '64',
  );

  await footer.click();
  await expect(page.getByRole('dialog', { name: 'Contas do Claude' })).toBeVisible();
});
