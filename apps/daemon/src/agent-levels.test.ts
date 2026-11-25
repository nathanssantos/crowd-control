import { DEFAULT_ENGINE_PROFILES } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { agentLevelInstructions } from './agent-levels.ts';

describe('levels handed to the project agent', () => {
  it('out of the box the agent is told opus at xhigh for complex work and opus at medium for simple work', () => {
    const text = agentLevelInstructions(DEFAULT_ENGINE_PROFILES);
    expect(text).toContain('Complex work');
    expect(text).toContain('model "opus", effort "xhigh"');
    expect(text).toContain('model "opus", effort "medium"');
  });

  it('the agent decides and the definition of an agent type wins over the level', () => {
    const text = agentLevelInstructions(DEFAULT_ENGINE_PROFILES);
    expect(text).toContain('You choose the level of each subagent');
    expect(text).toContain('keep the definition');
  });

  it('a model the agent tool does not accept by name is left to the session', () => {
    const text = agentLevelInstructions({
      complex: { model: 'claude-opus-5-5', effort: 'max' },
      simple: { model: null, effort: null },
    });
    expect(text).toContain('the model of this session (omit the model field), effort "max"');
    expect(text).toContain(
      'the model of this session (omit the model field), the default effort (omit the effort field)',
    );
  });
});
