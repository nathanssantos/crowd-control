import { describe, expect, it } from 'vitest';
import {
  type AgentIdentityView,
  identityInOneLine,
  identityOfAsker,
  identityOfSession,
} from './agentIdentity.ts';

function identity(overrides: Partial<AgentIdentityView> = {}): AgentIdentityView {
  return {
    name: 'checker',
    model: 'model-x',
    effort: 'low',
    modelAssumed: false,
    effortAssumed: false,
    ...overrides,
  };
}

describe('identity of an agent in one line', () => {
  it('says the name, the model and the effort', () => {
    expect(identityInOneLine(identity())).toBe('checker · model-x · esforço low');
  });

  it('leaves the name out where it is already shown', () => {
    expect(identityInOneLine(identity(), { nameAlreadyShown: 'checker' })).toBe(
      'model-x · esforço low',
    );
    expect(identityInOneLine(identity(), { nameAlreadyShown: 'Check the review' })).toBe(
      'checker · model-x · esforço low',
    );
  });

  it('adds the type of the agent only when it says something the name does not', () => {
    expect(
      identityInOneLine(identity(), { nameAlreadyShown: 'checker', agentType: 'code-review' }),
    ).toBe('code-review · model-x · esforço low');
    expect(
      identityInOneLine(identity(), { nameAlreadyShown: 'checker', agentType: 'checker' }),
    ).toBe('model-x · esforço low');
    expect(identityInOneLine(identity({ name: 'code-review' }), { agentType: 'code-review' })).toBe(
      'code-review · model-x · esforço low',
    );
  });

  it('leaves out a model and an effort that nobody knows', () => {
    expect(identityInOneLine(identity({ model: null, effort: null }))).toBe('checker');
    expect(identityInOneLine(identity({ effort: null }))).toBe('checker · model-x');
  });

  it('says that a model takes no effort level when the engine lists it without levels', () => {
    const models = [
      { value: 'model-x', displayName: 'X', description: '', effortLevels: [] },
      { value: 'model-y', displayName: 'Y', description: '', effortLevels: ['low' as const] },
    ];
    expect(identityInOneLine(identity({ effort: null }), { models })).toBe(
      'checker · model-x · sem nível de esforço',
    );
    expect(identityInOneLine(identity({ model: 'model-y', effort: null }), { models })).toBe(
      'checker · model-y',
    );
    expect(identityInOneLine(identity({ model: 'model-z', effort: null }), { models })).toBe(
      'checker · model-z',
    );
  });

  it('an effort nobody confirmed gives way when the model takes no effort level', () => {
    const models = [{ value: 'model-x', displayName: 'X', description: '', effortLevels: [] }];
    expect(identityInOneLine(identity({ effortAssumed: true }), { models })).toBe(
      'checker · model-x · sem nível de esforço',
    );
    expect(identityInOneLine(identity(), { models })).toBe('checker · model-x · esforço low');
  });
});

describe('identity of the lead of a session', () => {
  const lead = {
    main: true,
    model: null,
    effort: null,
    chosenModel: null,
    chosenEffort: null,
  } as const;

  it('uses what the engine reported before what was asked for', () => {
    const seen = identityOfSession(
      { ...lead, model: 'model-x', effort: 'high', chosenModel: 'opus', chosenEffort: 'high' },
      { model: 'model-y', effort: null },
    );
    expect(seen).toMatchObject({ model: 'model-y', effort: 'high', effortAssumed: false });
  });

  it('falls back to what was asked for, and marks the effort as not confirmed', () => {
    const asked = identityOfSession({ ...lead, chosenModel: 'opus', chosenEffort: 'xhigh' });
    expect(asked).toMatchObject({ model: 'opus', effort: 'xhigh', effortAssumed: true });
  });

  it('has neither model nor effort when nothing was asked or reported', () => {
    expect(identityOfSession(lead)).toMatchObject({
      model: null,
      effort: null,
      effortAssumed: false,
    });
  });

  it('notes an effort the engine lowered only once the engine reported one', () => {
    const lowered = identityOfSession({ ...lead, effort: 'high', chosenEffort: 'xhigh' });
    expect(lowered.effortNote).toBe('pedido: xhigh · em uso: high');
    expect(identityOfSession({ ...lead, chosenEffort: 'xhigh' }).effortNote).toBeUndefined();
    expect(
      identityOfSession({ ...lead, effort: 'xhigh', chosenEffort: 'xhigh' }).effortNote,
    ).toBeUndefined();
  });

  it('the lead that asks takes from the session what the request does not say', () => {
    const asker = { agentId: null, name: null, agentType: null, model: null, effort: null };
    const session = { ...lead, model: 'model-x', chosenEffort: 'xhigh' as const };
    expect(identityOfAsker(asker, session)).toMatchObject({
      name: 'Agente do projeto',
      model: 'model-x',
      effort: 'xhigh',
      effortAssumed: true,
    });
    expect(identityOfAsker({ ...asker, effort: 'high' }, session)).toMatchObject({
      effort: 'high',
      effortAssumed: false,
    });
  });

  it('a subagent that asks keeps what its own request says', () => {
    const asker = { agentId: 'a1', name: 'checker', agentType: null, model: null, effort: null };
    const session = { ...lead, model: 'model-x', chosenEffort: 'xhigh' as const };
    expect(identityOfAsker(asker, session)).toMatchObject({
      name: 'checker',
      model: null,
      effort: null,
    });
  });
});
