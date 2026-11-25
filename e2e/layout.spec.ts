import { expect, type Locator, test } from '@playwright/test';
import { sendRequest, signInWithProject } from './support.ts';

const SMALL_CONTROL = 32;
const NORMAL_CONTROL = 36;

async function heightsOf(controls: Locator): Promise<number[]> {
  await expect(controls.first()).toBeVisible();
  const heights = await controls.evaluateAll((elements) =>
    elements.map((element) => element.getBoundingClientRect().height),
  );
  return [...new Set(heights)];
}

async function widthOf(locator: Locator): Promise<number> {
  return locator.evaluate((element) => element.getBoundingClientRect().width);
}

test('the controls of the session header are all small, and those of the message are all normal', async ({
  page,
}) => {
  await signInWithProject(page);
  await sendRequest(page, 'Leave the draft of the review', { parallel: true });
  await expect(page.getByRole('button', { name: 'Permitir', exact: true })).toBeVisible();

  const engine = page.getByRole('button', { name: /^Motor: / });
  const mode = page.getByRole('combobox', { name: 'Modo de permissão' });
  expect(await heightsOf(engine)).toEqual([SMALL_CONTROL]);
  expect(await heightsOf(mode)).toEqual([SMALL_CONTROL]);
  expect(await heightsOf(page.getByRole('button', { name: 'Interromper' }))).toEqual([
    SMALL_CONTROL,
  ]);
  expect(await heightsOf(page.getByRole('button', { name: 'Histórico de conversas' }))).toEqual([
    SMALL_CONTROL,
  ]);
  await expect(mode).toContainText(/^Modo · /);

  expect(await heightsOf(page.getByRole('button', { name: 'Anexar imagem' }))).toEqual([
    NORMAL_CONTROL,
  ]);
  expect(await heightsOf(page.getByRole('button', { name: 'Enviar', exact: true }))).toEqual([
    NORMAL_CONTROL,
  ]);

  await page.getByRole('tab', { name: 'Fluxo' }).click();
  expect(await heightsOf(page.getByRole('radiogroup', { name: 'Apresentação' }))).toEqual([
    NORMAL_CONTROL,
  ]);
  expect(await heightsOf(page.getByRole('button', { name: 'Aproximar' }))).toEqual([
    NORMAL_CONTROL,
  ]);
});

test('the conversation and the message grow with the window', async ({ page }) => {
  await signInWithProject(page);
  await sendRequest(page, 'Leave the draft of the review', { parallel: true });
  await expect(page.getByRole('button', { name: 'Permitir', exact: true })).toBeVisible();

  await page.setViewportSize({ width: 2000, height: 1000 });
  const conversation = page.getByRole('region', { name: 'Conversa' });
  const message = page.getByRole('textbox', { name: 'Mensagem para o agente' });
  const gutters = 32;
  const room = (await widthOf(conversation)) - gutters;
  expect(room).toBeGreaterThan(1200);
  expect(await widthOf(message)).toBe(room);
  expect(await widthOf(page.getByRole('region', { name: 'Esperando a sua resposta' }))).toBe(room);
  expect(await widthOf(conversation.locator(':scope > div'))).toBe(room);
});
