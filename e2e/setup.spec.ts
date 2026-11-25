import { expect, test } from '@playwright/test';
import { signInWithProject } from './support.ts';

test('the setup of a project says what is missing and hands the fix to an agent', async ({
  page,
}) => {
  await signInWithProject(page);
  await page.getByRole('button', { name: 'Opções de Loja' }).click();
  await page.getByRole('menuitem', { name: 'Configuração' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Configuração de Loja' })).toBeVisible();

  const required = page.getByRole('region', { name: 'Falta para trabalhar' });
  await expect(required.getByRole('listitem').filter({ hasText: 'java 21' })).toContainText(
    'install JDK 21 and point JAVA_HOME at it',
  );
  await expect(
    page
      .getByRole('region', { name: 'Opcional' })
      .getByRole('listitem')
      .filter({ hasText: 'docker' }),
  ).toContainText('open Docker Desktop');
  await expect(page.getByRole('region', { name: 'Chaves que faltam' })).toContainText(
    'BOARD_API_TOKEN',
  );
  await expect(page.getByRole('region', { name: 'Chaves gravadas' })).toContainText('GITHUB_TOKEN');

  await page.getByRole('button', { name: 'Resolver com o agente' }).click();
  await expect(page).toHaveURL(/\/sessions\//);
  await expect(
    page.getByRole('region', { name: 'Conversa' }).getByText('/setup-project', { exact: true }),
  ).toBeVisible();
});
