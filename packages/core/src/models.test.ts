import { describe, expect, it } from 'vitest';
import { modelTakesEffort } from './models.ts';

describe('whether a model takes an effort level', () => {
  const models = [
    {
      value: 'opus',
      displayName: 'Opus',
      description: '',
      effortLevels: ['low' as const, 'high' as const],
    },
    { value: 'haiku', displayName: 'Haiku', description: '', effortLevels: [] },
  ];

  it('is known by the name the person picks or by the full name the engine reports', () => {
    expect(modelTakesEffort(models, 'opus')).toBe(true);
    expect(modelTakesEffort(models, 'claude-haiku-5-5')).toBe(false);
  });

  it('is unknown for a model the engine did not list, or for no model', () => {
    expect(modelTakesEffort(models, 'other-model')).toBeNull();
    expect(modelTakesEffort(models, null)).toBeNull();
  });
});
