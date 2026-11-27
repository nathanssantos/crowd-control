import { expect, type Locator, test } from '@playwright/test';
import { openProjectScreen, signIn, signInWithProject } from './support.ts';

const SMALL_CONTROL = 32;
const NORMAL_CONTROL = 36;

async function heightsOf(controls: Locator): Promise<number[]> {
  await expect(controls.first()).toBeVisible();
  const heights = await controls.evaluateAll((elements) =>
    elements.map((element) => element.getBoundingClientRect().height),
  );
  return [...new Set(heights)];
}

test('every screen opens alone: the title and the content, with no panel around it', async ({
  page,
}) => {
  await signInWithProject(page);
  const screens = [
    { path: '/setup', title: 'Configuração desta máquina' },
    { path: '/accounts', title: 'Contas do Claude' },
    { path: '/settings', title: 'Configurações' },
    { path: '/observation', title: 'Sessões do terminal' },
  ];
  for (const { path, title } of screens) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(page.getByRole('navigation')).toHaveCount(0);
    await expect(page.getByRole('complementary')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Novo pedido/ })).toHaveCount(0);
    await expect(page.getByRole('main')).toHaveCount(1);
  }
});

test('the controls of a loop header are all small, and those of the settings are all normal', async ({
  page,
}) => {
  await signInWithProject(page);
  await openProjectScreen(page, 'Loops');
  await page.getByRole('link', { name: /epic-9.*Supplier form/ }).click();
  expect(
    await heightsOf(
      page.getByRole('button', { name: /^(Pausar o loop|Retomar o loop|Modo · |Concluir o loop)/ }),
    ),
  ).toEqual([SMALL_CONTROL]);

  await signIn(page);
  await page.goto('/settings');
  expect(
    await heightsOf(page.getByRole('main').locator('button[role="combobox"], button:not([role])')),
  ).toEqual([NORMAL_CONTROL]);
});
