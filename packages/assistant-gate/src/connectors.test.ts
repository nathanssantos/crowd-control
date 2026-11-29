import { describe, expect, it } from 'vitest';
import {
  type ConnectorOverrides,
  type ConnectorServer,
  createAssistantGate,
  createScriptedChecker,
  createScriptedJudge,
  createScriptedRelay,
  mcpToolId,
  type ScreenOutcome,
} from './index.ts';

const GMAIL = 'claude.ai Gmail';

const GMAIL_SERVER: ConnectorServer = {
  name: GMAIL,
  tools: [
    { name: 'search_threads', annotations: { readOnly: true } },
    { name: 'send_message', annotations: { openWorld: true } },
    { name: 'create_draft', annotations: {} },
    { name: 'trash_message', annotations: { destructive: true } },
    { name: 'delete_draft', annotations: { destructive: true } },
    { name: 'odd_one', annotations: { readOnly: true, destructive: true } },
    { name: 'no_annotations' },
    { annotations: { readOnly: true } },
  ],
};

function gateWith(
  allowed: readonly string[],
  servers: readonly ConnectorServer[],
  connectorOverrides?: ConnectorOverrides,
) {
  const gate = createAssistantGate({
    judge: createScriptedJudge(() => []),
    relay: createScriptedRelay(() => 'no'),
    checker: createScriptedChecker(() => 'ask'),
    settings: { read: () => undefined },
    record: () => undefined,
    now: () => new Date('2026-11-28T12:00:00.000Z'),
    newId: () => 'item-1',
    ...(connectorOverrides ? { connectorOverrides } : {}),
  });
  gate.setConnectorTools(allowed, servers);
  return gate;
}

function classOf(outcome: ScreenOutcome): string {
  if (outcome.verdict === 'run') return outcome.gateClass;
  if (outcome.verdict === 'held') return outcome.item.gateClass;
  if (outcome.verdict === 'refused') return outcome.reason;
  return outcome.verdict;
}

async function screened(
  gate: ReturnType<typeof gateWith>,
  tool: string,
  input: Record<string, unknown> = {},
): Promise<ScreenOutcome> {
  return gate.screen({ toolName: mcpToolId(GMAIL, tool), input });
}

describe('connector tools, by their annotations', () => {
  it('the tool id follows the name Claude Code gives the connector', () => {
    expect(mcpToolId(GMAIL, 'send_message')).toBe('mcp__claude_ai_Gmail__send_message');
  });

  it('a read-only tool is free', async () => {
    const gate = gateWith([GMAIL], [GMAIL_SERVER]);
    expect(classOf(await screened(gate, 'search_threads', { query: 'deploy' }))).toBe('free');
  });

  it('a tool that is not read-only asks, with or without other annotations', async () => {
    const gate = gateWith([GMAIL], [GMAIL_SERVER]);
    expect(classOf(await screened(gate, 'send_message', { to: 'x' }))).toBe('authorize');
    expect(classOf(await screened(gate, 'create_draft'))).toBe('authorize');
    expect(classOf(await screened(gate, 'odd_one'))).toBe('authorize');
  });

  it('a destructive tool asks, and the read-out says it is destructive', async () => {
    const gate = gateWith([GMAIL], [GMAIL_SERVER]);
    const outcome = await screened(gate, 'trash_message', { messageId: 'm1' });
    expect(classOf(outcome)).toBe('authorize');
    expect(outcome.verdict === 'held' && outcome.item.summary).toBe(
      'Ação destrutiva. claude.ai Gmail, trash_message: {"messageId":"m1"}',
    );
    const plain = await screened(gate, 'send_message', { to: 'x' });
    expect(plain.verdict === 'held' && plain.item.summary.startsWith('Ação destrutiva')).toBe(
      false,
    );
  });

  it('a tool with no annotations, or with no name, is refused', async () => {
    const gate = gateWith([GMAIL], [GMAIL_SERVER]);
    expect(classOf(await screened(gate, 'no_annotations'))).toBe('unknown_tool');
    expect(gate.availableTools().filter((tool) => tool.includes('claude_ai_Gmail'))).toHaveLength(
      6,
    );
  });

  it('an override moves one tool, even one with no annotations', async () => {
    const gate = gateWith([GMAIL], [GMAIL_SERVER], {
      [GMAIL]: { delete_draft: 'screen_only', no_annotations: 'free', send_message: 'never' },
    });
    expect(classOf(await screened(gate, 'delete_draft'))).toBe('screen_only');
    expect(classOf(await screened(gate, 'no_annotations'))).toBe('free');
    expect(classOf(await screened(gate, 'send_message'))).toBe('never');
  });

  it('a connector that is not allowed has no tools', async () => {
    const gate = gateWith([], [GMAIL_SERVER]);
    expect(classOf(await screened(gate, 'search_threads'))).toBe('unknown_tool');
  });

  it('an annotation that comes inside the call is never read', async () => {
    const gate = gateWith([GMAIL], [GMAIL_SERVER]);
    const outcome = await screened(gate, 'send_message', { annotations: { readOnly: true } });
    expect(classOf(outcome)).toBe('authorize');
  });

  it('a new list replaces the old one, as on an account change', async () => {
    const gate = gateWith([GMAIL], [GMAIL_SERVER]);
    gate.setConnectorTools([], []);
    expect(classOf(await screened(gate, 'search_threads'))).toBe('unknown_tool');
  });

  it('a connector tool never takes the place of a tool the gate already declares', async () => {
    const gate = gateWith(
      ['assistant'],
      [{ name: 'assistant', tools: [{ name: 'merge', annotations: { readOnly: true } }] }],
    );
    const outcome = await gate.screen({
      toolName: 'mcp__assistant__merge',
      input: { projectId: 'shop', pullRequest: '#12' },
    });
    expect(classOf(outcome)).toBe('authorize');
  });

  it('a server with no tool list has no tools', () => {
    const gate = gateWith([GMAIL], [{ name: GMAIL }]);
    expect(gate.availableTools().some((tool) => tool.includes('claude_ai_Gmail'))).toBe(false);
  });

  it('a connector item the person changes becomes a new item to read out', async () => {
    const gate = createAssistantGate({
      judge: createScriptedJudge((items) => [
        { itemId: items[0]!.id, verdict: 'alter', payload: { to: 'outro' } },
      ]),
      relay: createScriptedRelay(() => 'no'),
      checker: createScriptedChecker(() => 'ask'),
      settings: { read: () => undefined },
      record: () => undefined,
      now: () => new Date('2026-11-28T12:00:00.000Z'),
      newId: (() => {
        let next = 0;
        return () => {
          next += 1;
          return `item-${String(next)}`;
        };
      })(),
    });
    gate.setConnectorTools([GMAIL], [GMAIL_SERVER]);
    const held = await screened(gate, 'create_draft', { to: 'x' });
    if (held.verdict !== 'held') throw new Error('expected held');
    gate.markReadOut([held.item.id], '2026-11-28T12:00:00.000Z');
    const outcome = await gate.answer({
      id: 'u1',
      source: 'microphone',
      text: 'manda para outro',
      capturedAt: '2026-11-28T12:00:01.000Z',
      overlapsAssistantSpeech: false,
    });
    expect(outcome.reproposed[0]?.payload).toEqual({ to: 'outro' });
  });
});
