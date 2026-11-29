import type { EffortLevel } from '@anthropic-ai/claude-agent-sdk';
import { describe, expect, it } from 'vitest';
import { acceptedEffort, createAssistantBrain, type ModelChoice } from './brain.ts';
import { createFakeTransport, flush, sdk } from './testing/fake-query.ts';

const SONNET = {
  value: 'sonnet',
  resolvedModel: 'claude-sonnet-5-5',
  displayName: 'Sonnet',
  description: '',
  supportsEffort: true,
  supportedEffortLevels: ['low', 'medium', 'high'],
};
const HAIKU = { value: 'haiku', displayName: 'Haiku', description: '', supportsEffort: false };
const CHOICES: ModelChoice[] = [
  {
    id: 'sonnet',
    label: 'Sonnet',
    resolved: 'claude-sonnet-5-5',
    effortLevels: ['low', 'medium', 'high'],
  },
  { id: 'haiku', label: 'Haiku', resolved: null, effortLevels: [] },
];

function start(effort: EffortLevel | null, knownModels: ModelChoice[] | null = null) {
  const transport = createFakeTransport({ models: [SONNET, HAIKU] });
  const seen = { models: [] as (readonly ModelChoice[])[], warnings: [] as string[] };
  const brain = createAssistantBrain({
    startQuery: transport.startQuery,
    dataDirectory: '/data/assistant',
    configDirectory: null,
    model: 'sonnet',
    effort,
    knownModels,
    persona: { name: 'Case', text: '', traits: {} },
    gate: {
      startTurn: () => undefined,
      screen: () => Promise.reject(new Error('x')),
      setConnectorTools: () => undefined,
    },
    handlers: {
      onText: () => undefined,
      onInit: () => undefined,
      onTurnEnd: () => undefined,
      onFailed: () => undefined,
      onClosed: () => undefined,
      onModels: (models) => seen.models.push(models),
      onWarning: (text) => seen.warnings.push(text),
    },
  });
  const init = async () => {
    transport
      .last()
      .output.push(
        sdk({ type: 'system', subtype: 'init', model: 'm', tools: [], mcp_servers: [] }),
      );
    await flush();
    await flush();
  };
  return { transport, brain, seen, init };
}

describe('the effort of the session', () => {
  it('starts with the effort when the model is known to accept it', () => {
    const { transport } = start('high', CHOICES);
    expect(transport.last().options.effort).toBe('high');
  });

  it('a level the model does not accept is not sent, and a warning says so', () => {
    const { transport, seen } = start('max', CHOICES);
    expect(transport.last().options.effort).toBeUndefined();
    expect(seen.warnings).toHaveLength(1);
  });

  it('with no list of models yet, the effort waits for the list and then applies', async () => {
    const { transport, seen, init } = start('medium');
    expect(transport.last().options.effort).toBeUndefined();
    await init();
    expect(seen.models).toEqual([CHOICES]);
    expect(transport.last().effortChanges).toEqual(['medium']);
  });

  it('a change of effort applies to the running session, with no restart', async () => {
    const { transport, brain, init } = start(null, CHOICES);
    await init();
    await brain.changeEffort('low');
    await brain.changeEffort(null);
    expect(transport.runs).toHaveLength(1);
    expect(transport.last().effortChanges).toEqual(['low', null]);
  });

  it('a model change drops an effort the new model does not accept', async () => {
    const { transport, brain, init, seen } = start('high', CHOICES);
    await init();
    await brain.changeModel('haiku');
    expect(transport.last().effortChanges).toEqual([null]);
    expect(seen.warnings).toHaveLength(1);
  });

  it('a model is matched by its alias or its resolved id', () => {
    expect(acceptedEffort(CHOICES, { model: 'claude-sonnet-5-5', effort: 'low' })).toBe('low');
    expect(acceptedEffort(CHOICES, { model: 'opus', effort: 'low' })).toBeNull();
    expect(acceptedEffort(null, { model: 'sonnet', effort: 'low' })).toBeNull();
    expect(acceptedEffort(CHOICES, { model: 'sonnet', effort: null })).toBeNull();
  });
});
