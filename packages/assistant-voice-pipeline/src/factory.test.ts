import { describe, expect, it } from 'vitest';
import { MODELS_VARIABLE, pipelinePaths } from './factory.ts';

describe('where the pipeline finds the voice models', () => {
  const base = { repository: '/repo', dataDirectory: '/data' };

  it('the folder given wins, then the environment, then the checkout', () => {
    expect(
      pipelinePaths({ ...base, modelsDirectory: '/given' }, { [MODELS_VARIABLE]: '/env' })
        .modelsDirectory,
    ).toBe('/given');
    expect(pipelinePaths(base, { [MODELS_VARIABLE]: '/env' }).modelsDirectory).toBe('/env');
    expect(pipelinePaths(base, {}).modelsDirectory).toBe('/repo/.local/assistant-models');
  });
});
