import { assistantSettingSchemas, type AssistantToolName } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import {
  CLAUDE_IN_CHROME_TOOLS,
  CONNECTOR_OVERRIDES,
  connectorDeclarations,
  type ConnectorServer,
  TOOL_DECLARATIONS,
  type ToolDeclaration,
} from './declarations.ts';
import { settingSpoken } from './settings.ts';
import { SPOKEN_TEXT_CHARS } from './spoken.ts';
import { createManualHarness, SAMPLE_INPUTS, tool } from './testing/harness.ts';

const RAW = '{"tabId":296160542,"coordinate":[501,651],"ref":"e12345"}';
const RAW_DATA = /[{[]|"tabId"|\d{4,}/;

function rawEverywhere(value: unknown): unknown {
  if (typeof value === 'string') return RAW;
  if (typeof value === 'number') return 296160542;
  if (Array.isArray(value)) return value.map(rawEverywhere);
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [key, rawEverywhere(inner)]),
    );
  }
  return value;
}

function rawestInput(declaration: ToolDeclaration, sample: Record<string, unknown>) {
  const full = declaration.parse(rawEverywhere(sample));
  if (full !== null) return full;
  const fieldByField = Object.fromEntries(
    Object.entries(sample).map(([field, value]) => {
      const tried = declaration.parse({ ...sample, [field]: rawEverywhere(value) });
      return [field, tried === null ? value : rawEverywhere(value)];
    }),
  );
  return declaration.parse(fieldByField) ?? sample;
}

const CHROME_INPUTS = Object.keys(CLAUDE_IN_CHROME_TOOLS).flatMap((name) =>
  [
    'left_click',
    'right_click',
    'double_click',
    'triple_click',
    'left_click_drag',
    'hover',
    'key',
    'type',
    'screenshot',
    'something_new',
  ].map((action): [string, Record<string, unknown>] => [
    name,
    {
      action,
      text: RAW,
      value: RAW,
      coordinate: [501, 651],
      tabId: 296160542,
      action_summary: RAW,
      ref: 'ref_12345',
    },
  ]),
);

const SERVERS: ConnectorServer[] = [
  {
    name: 'playwright',
    tools: Object.keys(CONNECTOR_OVERRIDES.playwright ?? {}).map((name) => ({ name })),
  },
  { name: 'figma', tools: [{ name: 'download_figma_images' }, { name: 'get_figma_data' }] },
  { name: 'mail', tools: [{ name: 'purge_9999', annotations: { destructive: true } }] },
];

const CONNECTOR_INPUT = {
  key: RAW,
  text: RAW,
  fields: [{ name: RAW, value: RAW }],
  ref: 'e12345',
  nodeId: '1234:5678',
};

describe('the voice never reads raw data', () => {
  it.each(Object.keys(SAMPLE_INPUTS) as AssistantToolName[])(
    'the spoken sentence of %s has no raw data',
    (name) => {
      const declaration = TOOL_DECLARATIONS.get(tool(name))!;
      const spoken = declaration.speak(rawestInput(declaration, SAMPLE_INPUTS[name]));
      expect(spoken).not.toMatch(RAW_DATA);
      expect(spoken.length).toBeGreaterThan(0);
    },
  );

  it.each(CHROME_INPUTS)('the spoken sentence of Chrome %s %j has no raw data', (name, input) => {
    const spoken = TOOL_DECLARATIONS.get(`mcp__claude-in-chrome__${name}`)!.speak(input);
    expect(spoken).not.toMatch(RAW_DATA);
  });

  it('the spoken sentence of a Chrome batch has no raw data', () => {
    const declaration = TOOL_DECLARATIONS.get('mcp__claude-in-chrome__browser_batch')!;
    const input = declaration.parse({
      actions: CHROME_INPUTS.map(([name, memberInput]) => ({ name, input: memberInput })),
    });
    expect(input).not.toBeNull();
    expect(declaration.speak(input ?? {})).not.toMatch(RAW_DATA);
  });

  it.each(
    [
      ...connectorDeclarations({
        allowed: ['playwright', 'figma', 'mail'],
        servers: SERVERS,
        overrides: CONNECTOR_OVERRIDES,
      }),
    ].map(([id, declaration]): [string, ToolDeclaration] => [id, declaration]),
  )('the spoken sentence of %s has no raw data', (_id, declaration) => {
    expect(declaration.speak(CONNECTOR_INPUT)).not.toMatch(RAW_DATA);
  });

  it.each(Object.keys(assistantSettingSchemas) as (keyof typeof assistantSettingSchemas)[])(
    'the spoken sentence of a change to %s has no raw data',
    (key) => {
      for (const value of [RAW, 296160542, [RAW], { [RAW]: RAW }, true, null]) {
        expect(settingSpoken({ key, after: value })).not.toMatch(RAW_DATA);
      }
    },
  );

  it('the click of the live log is spoken as one short sentence, and the screen keeps it all', async () => {
    const harness = createManualHarness();
    const input = {
      action: 'left_click',
      action_summary: 'Opens the most recent livestream (26/11)',
      coordinate: [501, 651],
      tabId: 296160542,
    };
    const outcome = await harness.gate.screen({
      toolName: 'mcp__claude-in-chrome__computer',
      input,
    });
    expect(outcome).toMatchObject({
      verdict: 'held',
      item: { spoken: 'Clicar na página do Chrome', payload: input },
    });
    expect(outcome.verdict === 'held' ? outcome.item.summary : '').toContain('296160542');
  });

  it('what is typed is spoken, cut near eighty characters', async () => {
    const harness = createManualHarness();
    const text = 'a'.repeat(SPOKEN_TEXT_CHARS) + ' o resto que não cabe';
    const outcome = await harness.screen('browser_type', { target: 'Busca', text });
    const spoken = outcome.verdict === 'held' ? outcome.item.spoken : '';
    expect(spoken).toBe(`Digitar “${'a'.repeat(SPOKEN_TEXT_CHARS)}…”`);
  });

  it.each([
    ['agent_request', { sessionId: 'sessao-xyz', text: 'roda os testes' }, 'sessao-xyz'],
    ['agent_answer', { sessionId: 'sessao-xyz', answer: 'a segunda' }, 'sessao-xyz'],
    ['merge', { projectId: 'shop', pullRequest: 'PR-77' }, 'PR-77'],
    ['log_hours', { card: 'CARD-77', minutes: 30, note: 'Revisão' }, 'CARD-77'],
    ['read_file', { path: '/Users/case/dev/shop/README.md' }, '/Users/case'],
    ['focus_window', { windowId: 'w-77' }, 'w-77'],
    ['browser_navigate', { url: 'https://example.com/watch?v=abc' }, 'watch?v'],
  ] as const)('%s is spoken without its ids or paths', (name, input, hidden) => {
    const spoken = TOOL_DECLARATIONS.get(tool(name))!.speak(input);
    expect(spoken).not.toContain(hidden);
  });

  it('a short typed text is spoken whole', async () => {
    const harness = createManualHarness();
    const outcome = await harness.gate.screen({
      toolName: 'mcp__claude-in-chrome__computer',
      input: { action: 'type', text: 'Galãs Feios', tabId: 296160542 },
    });
    expect(outcome.verdict === 'held' ? outcome.item.spoken : '').toBe(
      'Digitar no Chrome: “Galãs Feios”',
    );
  });

  it('a setting change is spoken with its new value, without the old one', async () => {
    const harness = createManualHarness({ settings: { model: 'opus' } });
    const outcome = await harness.screen('setting_change', { key: 'model', value: 'sonnet' });
    expect(outcome.verdict === 'held' ? outcome.item.spoken : '').toBe(
      'Mudar o modelo para “sonnet”',
    );
  });
});
