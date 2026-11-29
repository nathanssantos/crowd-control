import type { BrowserFieldKind } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import type { ScreenOutcome } from './gate.ts';
import { CLAUDE_IN_CHROME_TOOL_NAMES } from './declarations.ts';
import { createManualHarness } from './testing/harness.ts';

function chrome(name: string): string {
  return `mcp__claude-in-chrome__${name}`;
}

function facts(field: BrowserFieldKind | null = null, pageUrl: string | null = null) {
  return { field, pageUrl };
}

function classOf(outcome: ScreenOutcome): string {
  if (outcome.verdict === 'run') return outcome.gateClass;
  if (outcome.verdict === 'held')
    return outcome.item.sensitive ? 'sensitive' : outcome.item.gateClass;
  if (outcome.verdict === 'refused') return outcome.reason;
  return outcome.verdict;
}

async function screened(
  name: string,
  input: Record<string, unknown>,
  callFacts = facts(),
  settings: Record<string, unknown> = {},
): Promise<string> {
  const harness = createManualHarness({ settings });
  return classOf(await harness.gate.screen({ toolName: chrome(name), input }, callFacts));
}

const MEASURED_CHROME_TOOLS = [
  'javascript_tool',
  'read_page',
  'find',
  'form_input',
  'computer',
  'browser_batch',
  'navigate',
  'resize_window',
  'gif_creator',
  'upload_image',
  'get_page_text',
  'tabs_context_mcp',
  'tabs_create_mcp',
  'tabs_close_mcp',
  'read_console_messages',
  'read_network_requests',
  'file_upload',
  'switch_browser',
  'list_connected_browsers',
  'select_browser',
];

describe('Claude in Chrome', () => {
  it('the table names exactly the tools the server listed on 28/11/2026', () => {
    expect([...CLAUDE_IN_CHROME_TOOL_NAMES].sort()).toEqual([...MEASURED_CHROME_TOOLS].sort());
  });

  it('a tool of the server that is not in the table is refused', async () => {
    expect(await screened('evaluate_everything', {})).toBe('unknown_tool');
  });

  it.each([
    ['navigate', { url: 'https://example.com' }],
    ['read_page', { tabId: 1 }],
    ['get_page_text', {}],
    ['find', { query: 'botão' }],
    ['tabs_create_mcp', {}],
    ['computer', { action: 'screenshot' }],
    ['computer', { action: 'scroll' }],
  ])('reading and navigating (%s %j) are free', async (name, input) => {
    expect(await screened(name, input)).toBe('free');
  });

  it.each([
    ['computer', { action: 'left_click', coordinate: [10, 20] }],
    ['computer', { action: 'key', text: 'Enter' }],
    ['computer', { action: 'type', text: 'relatório' }],
    ['computer', { action: 'something_new' }],
    ['computer', {}],
    ['form_input', { ref: 'campo', value: 'relatório' }],
    ['javascript_tool', { text: 'document.forms[0].submit()' }],
    ['file_upload', { paths: ['/tmp/a.pdf'] }],
    ['browser_batch', { actions: [{ name: 'computer', input: { action: 'left_click' } }] }],
    ['tabs_close_mcp', { tabId: 1 }],
  ])('in manual mode, acting on the page (%s %j) asks', async (name, input) => {
    expect(await screened(name, input)).toBe('authorize');
  });

  it.each([
    ['a password field', facts('password')],
    ['a verification code field', facts('one_time_code')],
    ['a payment field', facts('payment')],
  ])('typing into %s asks the person', async (_case, callFacts) => {
    expect(await screened('computer', { action: 'type', text: 'x' }, callFacts)).toBe('sensitive');
    expect(await screened('form_input', { ref: 'campo', value: 'x' }, callFacts)).toBe('sensitive');
  });

  it('a card number in what is typed asks the person', async () => {
    expect(await screened('form_input', { ref: 'campo', value: '4111 1111 1111 1111' })).toBe(
      'sensitive',
    );
    expect(
      await screened('computer', { action: 'type', text: '5555-5555-5555-4444' }, facts('other')),
    ).toBe('sensitive');
  });

  it('typing on a Teams address with sending off is refused', async () => {
    const teams = facts('other', 'https://teams.microsoft.com/v2/');
    expect(await screened('computer', { action: 'type', text: 'oi' }, teams)).toBe('never');
    expect(await screened('computer', { action: 'left_click' }, teams)).toBe('authorize');
    expect(
      await screened('computer', { action: 'type', text: 'oi' }, teams, { teamsSending: true }),
    ).toBe('authorize');
  });

  it('an input that is not an object is refused', async () => {
    expect(
      await screened('navigate', 'https://example.com' as unknown as Record<string, unknown>),
    ).toBe('invalid_input');
  });
});
