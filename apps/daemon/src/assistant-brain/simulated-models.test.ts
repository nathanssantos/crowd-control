import { describe, expect, it } from 'vitest';
import { simulatedModels } from './simulated-models.ts';

describe('the simulated models of the scripted service', () => {
  it('give a session that answers nothing and costs nothing', async () => {
    const models = simulatedModels();
    const brain = models.createBrain?.({} as never);
    if (brain === undefined) throw new Error('the simulated models give no brain');
    expect(() => {
      brain.send({} as never);
    }).not.toThrow();
    await expect(brain.contextUsage()).resolves.toEqual({
      totalTokens: 0,
      categories: [],
      mcpTools: [],
    });
    await expect(brain.cancel()).resolves.toBeUndefined();
    await expect(brain.changeModel('opus')).resolves.toBeUndefined();
    await expect(brain.changeEffort('low')).resolves.toBeUndefined();
    expect(() => {
      brain.changePersona({} as never);
      brain.changeAccount({} as never);
      brain.close();
    }).not.toThrow();
  });

  it('list no servers and write no cards', async () => {
    const models = simulatedModels();
    await expect(models.listMcpServers?.(null, '/home')).resolves.toEqual([]);
    await expect(models.writeCard?.({} as never)).resolves.toBeNull();
    await expect(models.writeOwnerCard?.({} as never)).resolves.toBeNull();
    expect(models.judge).toBeDefined();
    expect(models.relay).toBeDefined();
    expect(models.checker).toBeDefined();
  });
});

describe('the simulated spoken summary', () => {
  it('is made from the answer itself, by whole thoughts, with no model', async () => {
    const models = simulatedModels();
    await expect(
      models.summarizeAnswer?.({
        answer: 'Coloquei dois agentes:\n\n- um revisa\n- outro testa',
        language: 'pt-BR',
        maxWords: 75,
      }),
    ).resolves.toEqual({
      spoken: 'Coloquei dois agentes: um revisa. outro testa.',
      leftOut: false,
    });
  });
});
