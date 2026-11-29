import { describe, expect, it } from 'vitest';
import {
  type ConnectorServer,
  createAssistantGate,
  createScriptedChecker,
  createScriptedJudge,
  createScriptedRelay,
  mcpToolId,
  type ScreenOutcome,
} from './index.ts';
import type { CallFacts } from './declarations.ts';
import { createHarness } from './testing/harness.ts';

const PLAYWRIGHT: ConnectorServer = {
  name: 'playwright',
  tools: [
    'browser_navigate',
    'browser_snapshot',
    'browser_take_screenshot',
    'browser_console_messages',
    'browser_network_requests',
    'browser_click',
    'browser_type',
    'browser_fill_form',
    'browser_select_option',
    'browser_file_upload',
    'browser_press_key',
    'browser_handle_dialog',
    'browser_drag',
    'browser_evaluate',
    'browser_run_code_unsafe',
    'browser_something_new',
  ].map((name) => ({ name })),
};

const FIGMA: ConnectorServer = {
  name: 'figma',
  tools: [{ name: 'get_figma_data' }, { name: 'download_figma_images' }, { name: 'brand_new' }],
};

function gateWith(servers: readonly ConnectorServer[]) {
  const gate = createAssistantGate({
    judge: createScriptedJudge(() => []),
    relay: createScriptedRelay(() => 'no'),
    checker: createScriptedChecker(() => 'ask'),
    settings: { read: () => undefined },
    record: () => undefined,
    now: () => new Date('2026-11-28T12:00:00.000Z'),
    newId: () => 'item-1',
  });
  gate.setConnectorTools(
    servers.map((server) => server.name),
    servers,
  );
  return gate;
}

function classOf(outcome: ScreenOutcome): string {
  if (outcome.verdict === 'run') return outcome.gateClass;
  if (outcome.verdict === 'held')
    return outcome.item.sensitive ? 'sensitive' : outcome.item.gateClass;
  if (outcome.verdict === 'refused') return outcome.reason;
  return outcome.verdict;
}

async function screened(
  server: string,
  tool: string,
  input: Record<string, unknown> = {},
  facts?: CallFacts,
): Promise<string> {
  return classOf(
    await gateWith([PLAYWRIGHT, FIGMA]).screen({ toolName: mcpToolId(server, tool), input }, facts),
  );
}

describe('the person’s own MCP servers, through the gate', () => {
  it.each([
    'browser_navigate',
    'browser_snapshot',
    'browser_take_screenshot',
    'browser_console_messages',
    'browser_network_requests',
  ])('Playwright %s reads or navigates, and is free even with no annotations', async (tool) => {
    expect(await screened('playwright', tool, { url: 'https://example.com' })).toBe('free');
  });

  it.each([
    'browser_click',
    'browser_select_option',
    'browser_file_upload',
    'browser_press_key',
    'browser_handle_dialog',
    'browser_drag',
    'browser_evaluate',
    'browser_run_code_unsafe',
  ])('Playwright %s acts on the page and asks', async (tool) => {
    expect(await screened('playwright', tool, { ref: 'e1' })).toBe('authorize');
  });

  it('typing or filling asks, and a password, a code or a card typed asks the person', async () => {
    expect(await screened('playwright', 'browser_type', { ref: 'e1', text: 'relatório' })).toBe(
      'authorize',
    );
    const password: CallFacts = { pageUrl: null, field: 'password' };
    expect(
      await screened('playwright', 'browser_type', { ref: 'e1', text: 'segredo' }, password),
    ).toBe('sensitive');
    expect(
      await screened('playwright', 'browser_fill_form', {
        fields: [{ name: 'Cartão', value: '4111 1111 1111 1111' }],
      }),
    ).toBe('sensitive');
    expect(
      await screened('playwright', 'browser_fill_form', {
        fields: [{ name: 'Busca', value: 'tênis' }],
      }),
    ).toBe('authorize');
  });

  it('a Playwright tool the table does not name and with no annotations is refused', async () => {
    expect(await screened('playwright', 'browser_something_new')).toBe('unknown_tool');
  });

  it('figma reads are free, downloading files asks, an unknown tool is refused', async () => {
    expect(await screened('figma', 'get_figma_data', { fileKey: 'x' })).toBe('free');
    expect(await screened('figma', 'download_figma_images', { fileKey: 'x' })).toBe('authorize');
    expect(await screened('figma', 'brand_new')).toBe('unknown_tool');
  });
});

describe('the settings that choose the servers and the browser', () => {
  it('switching a server off is free; letting one in asks', async () => {
    const harness = createHarness({ settings: { allowedMcpServers: ['playwright', 'figma'] } });
    expect(
      classOf(
        await harness.screen('setting_change', { key: 'allowedMcpServers', value: ['playwright'] }),
      ),
    ).toBe('free');
    const widening = createHarness({ settings: { allowedMcpServers: ['playwright'] } });
    expect(
      classOf(
        await widening.screen('setting_change', {
          key: 'allowedMcpServers',
          value: ['playwright', 'figma'],
        }),
      ),
    ).toBe('authorize');
    const fromAll = createHarness({ settings: { allowedMcpServers: null } });
    expect(
      classOf(
        await fromAll.screen('setting_change', { key: 'allowedMcpServers', value: ['figma'] }),
      ),
    ).toBe('free');
    const backToAll = createHarness({ settings: { allowedMcpServers: ['figma'] } });
    expect(
      classOf(await backToAll.screen('setting_change', { key: 'allowedMcpServers', value: null })),
    ).toBe('authorize');
  });

  it('turning Claude in Chrome off is free; on asks', async () => {
    const on = createHarness({ settings: { claudeInChrome: true } });
    expect(
      classOf(await on.screen('setting_change', { key: 'claudeInChrome', value: false })),
    ).toBe('free');
    const off = createHarness({ settings: { claudeInChrome: false } });
    expect(
      classOf(await off.screen('setting_change', { key: 'claudeInChrome', value: true })),
    ).toBe('authorize');
  });
});
