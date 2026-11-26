import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { expectNoHorizontalScroll, signInWithProject } from './support.ts';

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
  { rule: 'label-content-name-mismatch', html: /aria-label="Conta em uso: / },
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

async function finishSession(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Permitir', exact: true }).click();
  await page.getByRole('radio', { name: /2 hours/ }).click();
  await page.getByRole('button', { name: 'Responder', exact: true }).click();
  await expect(page.getByText('Done. The write was allowed and I will log 2 hours.')).toBeVisible();
}

async function openSession(page: Page): Promise<void> {
  await page
    .getByRole('button', { name: /^Novo pedido/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'Novo pedido' });
  await dialog.getByLabel('Pedido', { exact: true }).fill('Termina isso aqui');
  await dialog.getByRole('radio', { name: /Sessão nova/ }).click();
  await dialog.getByRole('button', { name: 'Enviar' }).click();
  await expect(page).toHaveURL(/\/sessions\//);
  await expect(page.getByRole('button', { name: 'Permitir', exact: true })).toBeVisible();
}

for (const theme of THEMES) {
  test.describe(`every screen in the ${theme} theme`, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((chosen) => {
        window.localStorage.setItem('crowd-control:theme', chosen);
      }, theme);
      await signInWithProject(page);
    });

    test('the home page and the dialogs that open over it pass the scan', async ({ page }) => {
      const problems = await problemsOn(page, 'home');
      await page
        .getByRole('button', { name: /^Novo pedido/ })
        .first()
        .click();
      await expect(page.getByRole('dialog', { name: 'Novo pedido' })).toBeVisible();
      problems.push(...(await problemsOn(page, 'new request')));
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Configurações' }).click();
      problems.push(...(await problemsOn(page, 'settings')));
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: /^Conta em uso/ }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      problems.push(...(await problemsOn(page, 'accounts')));
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await page.getByRole('button', { name: 'Adicionar projeto' }).click();
      problems.push(...(await problemsOn(page, 'add a project')));
      expect(problems).toEqual([]);
    });

    test('a session, its questions, its flow and every tab of its panel pass the scan', async ({
      page,
    }) => {
      await openSession(page);
      const problems = await problemsOn(page, 'session waiting');
      for (const tab of ['Fluxo', 'Passos', 'Agentes', 'Entregáveis', 'Detalhes']) {
        await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).click();
        problems.push(...(await problemsOn(page, `session tab ${tab}`)));
      }
      await page.getByRole('tab', { name: 'Conversa', exact: true }).click();
      await finishSession(page);
      expect(problems).toEqual([]);
    });

    test('the tasks, a card, the loops and a loop pass the scan', async ({ page }) => {
      await page.getByRole('link', { name: 'Tarefas' }).click();
      await page.getByRole('button', { name: 'Atualizar tarefas de Loja' }).click();
      await expect(page.getByRole('link', { name: 'Supplier screen' }).first()).toBeVisible();
      const problems = await problemsOn(page, 'tasks as a list');
      await page.getByRole('radio', { name: 'Quadro' }).click();
      problems.push(...(await problemsOn(page, 'tasks as a board')));
      await page.getByRole('link', { name: 'Supplier screen' }).first().click();
      await expect(page.getByRole('heading', { level: 1, name: 'Supplier screen' })).toBeVisible();
      problems.push(...(await problemsOn(page, 'card')));
      await page.getByRole('button', { name: 'Opções de Loja' }).click();
      await page.getByRole('menuitem', { name: /^Loops/ }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Loops de Loja' })).toBeVisible();
      problems.push(...(await problemsOn(page, 'loops')));
      await page.getByRole('link', { name: /epic-9.*Supplier form/ }).click();
      await expect(page.getByRole('button', { name: '1 · Survey, concluído' })).toBeVisible();
      problems.push(...(await problemsOn(page, 'loop')));
      expect(problems).toEqual([]);
    });

    test('the setup of a project, its tabs and its adapter pass the scan', async ({ page }) => {
      await page.getByRole('button', { name: 'Opções de Loja' }).click();
      await page.getByRole('menuitem', { name: /^Configuração/ }).click();
      await expect(page.getByRole('region', { name: 'Adaptador do time' })).toBeVisible();
      const problems = await problemsOn(page, 'setup');
      const tools = page
        .getByRole('region', { name: 'Ferramentas', exact: true })
        .getByRole('button', { name: /^Ferramentas/ });
      await expect(tools).not.toContainText('Não conferido');
      if ((await tools.getAttribute('aria-expanded')) !== 'true') await tools.click();
      problems.push(...(await problemsOn(page, 'setup tools step')));
      for (const tab of ['Conexões', 'Terminal']) {
        await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).click();
        problems.push(...(await problemsOn(page, `setup tab ${tab}`)));
      }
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

for (const theme of THEMES) {
  test.describe(`the screens of the machine, the fleet and the plan in the ${theme} theme`, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((chosen) => {
        window.localStorage.setItem('crowd-control:theme', chosen);
      }, theme);
      await signInWithProject(page);
    });

    test('the machine, the terminal sessions and the worktrees pass the scan', async ({ page }) => {
      await page.getByRole('button', { name: 'Configurações' }).click();
      await page.getByRole('link', { name: 'Configuração da máquina' }).click();
      await expect(
        page.getByRole('heading', { level: 1, name: 'Configuração desta máquina' }),
      ).toBeVisible();
      await expect(page.getByText('Não conferido')).toHaveCount(0);
      const problems = await problemsOn(page, 'machine');
      await page.getByRole('button', { name: 'Configurações' }).click();
      await page.getByRole('link', { name: 'Sessões do terminal…' }).click();
      await expect(
        page.getByRole('heading', { level: 1, name: 'Sessões do terminal' }),
      ).toBeVisible();
      problems.push(...(await problemsOn(page, 'terminal sessions')));
      await page.getByRole('button', { name: 'Opções de Loja' }).click();
      await page.getByRole('menuitem', { name: /^Worktrees/ }).click();
      await expect(
        page.getByRole('heading', { level: 1, name: 'Worktrees de Loja' }),
      ).toBeVisible();
      problems.push(...(await problemsOn(page, 'worktrees')));
      expect(problems).toEqual([]);
    });

    test('the plan, the meeting summary and the hours form pass the scan', async ({ page }) => {
      await page.getByRole('link', { name: 'Planejamento' }).click();
      await page.getByRole('button', { name: 'Atualizar fontes' }).click();
      await expect(
        page
          .getByRole('region', { name: 'A planejar' })
          .getByRole('link', { name: 'Supplier screen' }),
      ).toBeVisible();
      const problems = await problemsOn(page, 'plan');
      await page.getByRole('button', { name: 'Resumo para a reunião' }).click();
      await expect(page.getByRole('dialog', { name: 'Resumo para a reunião' })).toBeVisible();
      problems.push(...(await problemsOn(page, 'meeting summary')));
      await page.keyboard.press('Escape');
      await page.getByRole('link', { name: 'Tarefas' }).click();
      await page.getByRole('button', { name: 'Atualizar tarefas de Loja' }).click();
      await page.getByRole('link', { name: 'Supplier screen' }).first().click();
      await page.getByRole('button', { name: 'Lançar horas' }).click();
      await expect(page.getByRole('dialog', { name: 'Lançar horas em SHOP-3' })).toBeVisible();
      problems.push(...(await problemsOn(page, 'hours form')));
      await page.keyboard.press('Escape');
      expect(problems).toEqual([]);
    });
  });
}

test.describe('on a phone', () => {
  test.use({ viewport: PHONE });

  test('the menu, a session and its flow pass the scan', async ({ page }) => {
    await signInWithProject(page);
    const problems = await problemsOn(page, 'home');
    await page.getByRole('button', { name: 'Abrir o menu' }).click();
    problems.push(...(await problemsOn(page, 'drawer')));
    await page.keyboard.press('Escape');
    await openSession(page);
    problems.push(...(await problemsOn(page, 'session')));
    await page.getByRole('tab', { name: 'Fluxo', exact: true }).click();
    problems.push(...(await problemsOn(page, 'flow')));
    await page.getByRole('tab', { name: 'Conversa', exact: true }).click();
    await finishSession(page);
    expect(problems).toEqual([]);
  });
});

test.describe('at 320 px wide, as at a zoom of 400%', () => {
  test.use({ viewport: FOUR_HUNDRED_PERCENT_ZOOM });

  test('no page scrolls sideways', async ({ page }) => {
    await signInWithProject(page);
    await expectNoHorizontalScroll(page);
    await openSession(page);
    await expectNoHorizontalScroll(page);
    await finishSession(page);
    await page.getByRole('button', { name: 'Abrir o menu' }).click();
    await page.getByRole('link', { name: 'Tarefas' }).click();
    await page.getByRole('button', { name: 'Atualizar tarefas de Loja' }).click();
    await expect(page.getByRole('link', { name: 'Supplier screen' }).first()).toBeVisible();
    await expectNoHorizontalScroll(page);
    await page.getByRole('button', { name: 'Abrir o menu' }).click();
    await page.getByRole('button', { name: 'Opções de Loja' }).click();
    await page.getByRole('menuitem', { name: /^Configuração/ }).click();
    await expect(page.getByRole('region', { name: 'Adaptador do time' })).toBeVisible();
    await expectNoHorizontalScroll(page);
  });
});

test.describe('what the scan cannot see', () => {
  test.beforeEach(async ({ page }) => {
    await signInWithProject(page);
  });

  test('a menu holds the focus while it is open and gives it back to its button', async ({
    page,
  }) => {
    const help = page.getByRole('button', { name: 'Ajuda e guias' });
    await help.focus();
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
    await expect(help).toBeFocused();
  });

  test('a card named by its title tells the rest of what it shows as its description', async ({
    page,
  }) => {
    await expect(page.getByRole('button', { name: /^Conta em uso:/ })).toHaveAccessibleDescription(
      /\S/,
    );
    await page.getByRole('button', { name: 'Opções de Loja' }).click();
    await page.getByRole('menuitem', { name: /^Loops/ }).click();
    await page.getByRole('link', { name: /epic-9.*Supplier form/ }).click();
    await expect(
      page.getByRole('button', { name: '5 · Orphan, bloqueado' }),
    ).toHaveAccessibleDescription(/\S/);
  });

  test('a dialog takes the focus, keeps it, and gives it back when it closes', async ({ page }) => {
    const trigger = page.getByRole('button', { name: /^Novo pedido/ }).first();
    await trigger.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Novo pedido' });
    await expect(dialog).toBeVisible();
    for (let press = 0; press < 12; press += 1) {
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
