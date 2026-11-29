import { expect, type Page, test } from '@playwright/test';
import { openProjectScreen, postToService, signIn, signInWithProject } from './support.ts';

const LIST_TEXT_PX = 13;
const SCREEN_TITLE_PX = 14;
const DESKTOP = { width: 1280, height: 820 };
const TAB = { width: 300, height: 560 };

test.describe.configure({ mode: 'serial' });

async function textAboveItsCap(page: Page): Promise<string[]> {
  return page.evaluate(
    ({ largest, screenTitle }) => {
      const fields =
        'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=hidden]), textarea, select';
      const found: string[] = [];
      for (const element of Array.from(document.querySelectorAll('body *'))) {
        const ownText = Array.from(element.childNodes)
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent ?? '')
          .join(' ')
          .trim();
        if (ownText === '' && !element.matches(fields)) continue;
        if (element.closest('.sr-only, [data-watermark]') !== null) continue;
        const box = element.getBoundingClientRect();
        if (box.width <= 1 || box.height <= 1) continue;
        const size = Number.parseFloat(getComputedStyle(element).fontSize);
        const limit = element.closest('h1') === null ? largest : screenTitle;
        if (size > limit)
          found.push(`${String(size)}px ${element.tagName} "${ownText.slice(0, 40)}"`);
      }
      return found;
    },
    { largest: LIST_TEXT_PX, screenTitle: SCREEN_TITLE_PX },
  );
}

test('in the tab, the pending request and the waiting items use the size of the editor lists', async ({
  page,
}) => {
  await page.setViewportSize(TAB);
  await signIn(page);
  await postToService(page, '/settings', {
    assistant: { name: 'Case', projectRequestDelayMs: 10000 },
  });
  await postToService(page, '/assistant/conversation', {
    project: { sessionId: 'scripted-vscode' },
  });
  await page.goto('/assistant?theme=dark&statusText=shown');
  await postToService(page, '/assistant/simulate', {
    kind: 'pending_request',
    text: 'roda os testes do checkout',
  });
  await postToService(page, '/assistant/simulate', {
    kind: 'propose',
    summary: 'Mudar o modelo para o Opus',
    gateClass: 'authorize',
    setting: { key: 'model', before: 'sonnet', after: 'opus' },
  });
  await expect(page.getByRole('region', { name: 'Pedido esperando' })).toContainText(
    'roda os testes do checkout',
  );
  await expect(page.getByRole('region', { name: 'Esperando a sua autorização' })).toBeVisible();
  expect(await textAboveItsCap(page)).toEqual([]);
  await page.keyboard.press('Escape');
  await postToService(page, '/assistant/conversation', { sessionId: null });
});

test('on the settings screen, the title is at most 14 px and every other text at most 13 px', async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page);
  await page.goto('/settings');
  await expect(page.getByRole('heading', { level: 1, name: 'Configurações' })).toBeVisible();
  expect(await textAboveItsCap(page)).toEqual([]);
});

test('in a loop and its pause dialog, the title is at most 14 px and the section and dialog titles at most 13 px', async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await signInWithProject(page);
  await openProjectScreen(page, 'Loops');
  await page.getByRole('link', { name: /to-steer.*Loop to steer/ }).click();
  await page.getByRole('button', { name: 'Pausar o loop' }).click();
  await expect(page.getByRole('dialog', { name: 'Pausar o loop' })).toBeVisible();
  expect(await textAboveItsCap(page)).toEqual([]);
  await page.keyboard.press('Escape');
});
