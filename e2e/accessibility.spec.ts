import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import {
  expectNoHorizontalScroll,
  removeFakeAnswers,
  openProjectScreen,
  openTerminalsWithoutTheService,
  PROJECT,
  signInWithProject,
} from './support.ts';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const THEMES = ['light', 'dark'] as const;
const PHONE = { width: 390, height: 800 };
const FOUR_HUNDRED_PERCENT_ZOOM = { width: 320, height: 640 };

interface AcceptedFinding {
  rule: string;
  html: RegExp;
}

const CARDS_NAMED_BY_TITLE: AcceptedFinding[] = [
  { rule: 'label-content-name-mismatch', html: /data-flow-node=/ },
];

async function settled(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }),
  );
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (animation) =>
          animation.playState !== 'running' ||
          animation.effect?.getComputedTiming().iterations === Infinity,
      ),
  );
}

async function problemsOn(page: Page, screen: string): Promise<string[]> {
  await settled(page);
  const result = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  return result.violations.flatMap((violation) =>
    violation.nodes
      .filter(
        (node) =>
          !CARDS_NAMED_BY_TITLE.some(
            (accepted) => accepted.rule === violation.id && accepted.html.test(node.html),
          ),
      )
      .map(
        (node) =>
          `${screen}: ${violation.id} at ${node.target.join(' ')} (${node.failureSummary?.split('\n')[1]?.trim() ?? ''})`,
      ),
  );
}

async function openStep(page: Page, name: string): Promise<void> {
  const head = page
    .getByRole('region', { name, exact: true })
    .getByRole('button', { name: new RegExp(`^${name}`) });
  await expect(head).not.toContainText('Não conferido');
  if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click();
}

for (const theme of THEMES) {
  test.describe(`every screen in the ${theme} theme`, () => {
    test.beforeEach(async ({ page }) => {
      await signInWithProject(page);
      await page.goto(`/?theme=${theme}`);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    });

    test('the list of screens, the accounts and the settings pass the scan', async ({ page }) => {
      const problems = await problemsOn(page, 'screens');
      await page.getByRole('link', { name: 'Contas do Claude' }).click();
      await expect(page.getByRole('list', { name: 'Ordem de uso' })).toBeVisible();
      problems.push(...(await problemsOn(page, 'accounts')));
      await page.goto(`/settings?theme=${theme}`);
      await expect(page.getByRole('heading', { level: 1, name: 'Configurações' })).toBeVisible();
      problems.push(...(await problemsOn(page, 'settings')));
      expect(problems).toEqual([]);
    });

    test('the machine, its terminal steps and the terminal sessions pass the scan', async ({
      page,
    }) => {
      await page.getByRole('link', { name: 'Configuração desta máquina' }).click();
      await openStep(page, 'Claude Code');
      await expect(page.getByText('Não conferido')).toHaveCount(0);
      const problems = await problemsOn(page, 'machine');
      await page.goto(`/observation?theme=${theme}`);
      await expect(
        page.getByRole('heading', { level: 1, name: 'Sessões do terminal' }),
      ).toBeVisible();
      problems.push(...(await problemsOn(page, 'terminal sessions')));
      expect(problems).toEqual([]);
    });

    test('the loops and a loop pass the scan', async ({ page }) => {
      await page
        .getByRole('region', { name: PROJECT })
        .getByRole('link', { name: 'Loops' })
        .click();
      await expect(page.getByRole('heading', { level: 1, name: 'Loops de Loja' })).toBeVisible();
      const problems = await problemsOn(page, 'loops');
      await page.getByRole('link', { name: /epic-9.*Supplier form/ }).click();
      await expect(page.getByRole('button', { name: '1 · Survey, concluído' })).toBeVisible();
      problems.push(...(await problemsOn(page, 'loop')));
      expect(problems).toEqual([]);
    });

    test('the setup of a project, its terminal steps, its tabs and its adapter pass the scan', async ({
      page,
    }) => {
      await page
        .getByRole('region', { name: PROJECT })
        .getByRole('link', { name: 'Configuração do projeto' })
        .click();
      await expect(page.getByRole('region', { name: 'Adaptador do time' })).toBeVisible();
      const problems = await problemsOn(page, 'setup');
      await openStep(page, 'Ferramentas');
      await openTerminalsWithoutTheService(page);
      await page.getByRole('button', { name: 'Abrir no terminal: gh' }).click();
      await expect(page.getByRole('region', { name: 'Rode o comando num terminal' })).toBeVisible();
      await removeFakeAnswers(page);
      problems.push(...(await problemsOn(page, 'setup tools step with its terminal steps')));
      await page.getByRole('tab', { name: /^Conexões/ }).click();
      problems.push(...(await problemsOn(page, 'setup tab Conexões')));
      await page.getByRole('tab', { name: /^Passos/ }).click();
      await page.getByRole('link', { name: 'Editar o adaptador' }).click();
      problems.push(...(await problemsOn(page, 'adapter')));
      await page.getByRole('button', { name: /Conferir e gravar/ }).click();
      await expect(
        page.getByRole('region', { name: 'O arquivo que vai ser gravado' }),
      ).toBeVisible();
      problems.push(...(await problemsOn(page, 'adapter review')));
      expect(problems).toEqual([]);
    });
  });
}

test.describe('on a phone', () => {
  test.use({ viewport: PHONE });

  test('the list of screens, the setup and the accounts pass the scan', async ({ page }) => {
    await signInWithProject(page);
    const problems = await problemsOn(page, 'screens');
    await openProjectScreen(page, 'Configuração do projeto');
    await expect(page.getByRole('region', { name: 'Adaptador do time' })).toBeVisible();
    problems.push(...(await problemsOn(page, 'setup')));
    await page.goto('/accounts');
    await expect(page.getByRole('list', { name: 'Ordem de uso' })).toBeVisible();
    problems.push(...(await problemsOn(page, 'accounts')));
    expect(problems).toEqual([]);
  });
});

test.describe('at 320 px wide, as at a zoom of 400%', () => {
  test.use({ viewport: FOUR_HUNDRED_PERCENT_ZOOM });

  test('no screen scrolls sideways', async ({ page }) => {
    await signInWithProject(page);
    await expectNoHorizontalScroll(page);
    for (const path of ['/setup', '/accounts', '/settings', '/observation']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expectNoHorizontalScroll(page);
    }
    await openProjectScreen(page, 'Loops');
    await expect(page.getByRole('heading', { level: 1, name: 'Loops de Loja' })).toBeVisible();
    await expectNoHorizontalScroll(page);
    await page.getByRole('link', { name: /epic-9.*Supplier form/ }).click();
    await expect(page.getByRole('list', { name: 'Itens do loop' })).toBeVisible();
    await expectNoHorizontalScroll(page);
    await openProjectScreen(page, 'Configuração do projeto');
    await expect(page.getByRole('region', { name: 'Adaptador do time' })).toBeVisible();
    await expectNoHorizontalScroll(page);
  });
});

test.describe('what the scan cannot see', () => {
  test.beforeEach(async ({ page }) => {
    await signInWithProject(page);
    await openProjectScreen(page, 'Loops');
  });

  test('a menu holds the focus while it is open and gives it back to its button', async ({
    page,
  }) => {
    await page.getByRole('link', { name: /to-steer.*Loop to steer/ }).click();
    const trigger = page.getByRole('button', { name: /^Modo · / });
    await trigger.focus();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    for (let press = 0; press < 3; press += 1) {
      await page.keyboard.press('Tab');
      await expect(menu).toBeVisible();
      expect(await menu.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });

  test('a card named by its title tells the rest of what it shows as its description', async ({
    page,
  }) => {
    await page.getByRole('link', { name: /epic-9.*Supplier form/ }).click();
    await expect(
      page.getByRole('button', { name: '5 · Orphan, bloqueado' }),
    ).toHaveAccessibleDescription(/\S/);
  });

  test('a dialog takes the focus, keeps it, and gives it back when it closes', async ({ page }) => {
    await page.getByRole('link', { name: /epic-9.*Supplier form/ }).click();
    const trigger = page.getByRole('button', { name: 'Concluir o loop' });
    await trigger.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Concluir o loop' });
    await expect(dialog).toBeVisible();
    for (let press = 0; press < 6; press += 1) {
      await page.keyboard.press('Tab');
      expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(
        true,
      );
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
});
