import { expect, test } from '@playwright/test';
import { signInWithProject } from './support.ts';

test('a slash in the request offers the skills of the project', async ({ page }) => {
  await signInWithProject(page);
  await page
    .getByRole('button', { name: /^Novo pedido/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'Novo pedido' });
  const request = dialog.getByLabel('Pedido', { exact: true });
  await request.pressSequentially('/del');

  const skills = page.getByRole('listbox', { name: 'Skills do projeto' });
  await expect(skills.getByRole('option', { name: /\/deliver/ })).toContainText(
    'Takes a finished branch to an open review.',
  );
  await page.keyboard.press('Enter');
  await expect(request).toHaveValue('/deliver ');
  await expect(skills).toBeHidden();
});
