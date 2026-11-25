import type { EngineProfiles, ModelOption } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import {
  effortLevelsOf,
  engineSummary,
  FALLBACK_MODELS,
  profileMatching,
  sessionEngineLabel,
} from './engine.ts';

const profiles: EngineProfiles = {
  complex: { model: 'opus', effort: 'xhigh' },
  simple: { model: 'opus', effort: 'medium' },
};

const models: ModelOption[] = [
  { value: 'sonnet', displayName: 'Sonnet', description: '', effortLevels: ['low', 'high'] },
];

describe('engine profiles', () => {
  it('a profile reads as model and effort, with the default named when one is missing', () => {
    expect(engineSummary({ model: 'opus', effort: 'xhigh' })).toBe('opus · xhigh');
    expect(engineSummary({ model: null, effort: null })).toBe('padrão · padrão');
  });

  it('a known model offers its own levels, and an unknown one offers all five', () => {
    expect(effortLevelsOf(models, 'sonnet')).toEqual(['low', 'high']);
    expect(effortLevelsOf(models, 'never-reported')).toHaveLength(5);
    expect(effortLevelsOf(models, null)).toHaveLength(5);
  });

  it('the fallback offers the four aliases', () => {
    expect(FALLBACK_MODELS.map((model) => model.value)).toEqual([
      'opus',
      'sonnet',
      'haiku',
      'fable',
    ]);
  });

  it('an agent on the effort of a profile is on that level, by alias or by full model name', () => {
    expect(profileMatching(profiles, { model: 'opus', effort: 'medium' })).toBe('simple');
    expect(profileMatching(profiles, { model: 'claude-opus-5-5', effort: 'xhigh' })).toBe(
      'complex',
    );
    expect(profileMatching(profiles, { model: null, effort: 'medium' })).toBe('simple');
  });

  it('an agent that matches neither profile has no level', () => {
    expect(profileMatching(profiles, { model: 'opus', effort: 'low' })).toBeNull();
    expect(profileMatching(profiles, { model: 'claude-haiku-5-5', effort: 'medium' })).toBeNull();
    expect(profileMatching(profiles, { model: 'opus', effort: null })).toBeNull();
  });

  it('a session on a task profile is named by it, and any other by its model and effort', () => {
    const session = {
      profile: 'complex' as const,
      model: 'claude-opus-5-5',
      effort: 'xhigh',
      chosenModel: 'opus',
      chosenEffort: 'xhigh' as const,
    };
    expect(sessionEngineLabel(session)).toBe('Complexa');
    expect(sessionEngineLabel({ ...session, profile: 'simple' })).toBe('Simples');
    expect(sessionEngineLabel({ ...session, profile: 'custom', chosenEffort: 'max' })).toBe(
      'opus · max',
    );
    expect(
      sessionEngineLabel({ ...session, profile: 'custom', chosenModel: null, chosenEffort: null }),
    ).toBe('claude-opus-5-5 · padrão');
  });
});
