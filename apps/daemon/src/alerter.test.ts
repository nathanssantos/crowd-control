import { describe, expect, it } from 'vitest';
import { alertFor, createSystemAlerter, reasonOfAttention, silentAlerter } from './alerter.ts';

describe('alert text', () => {
  it('names the project and says what the agent needs', () => {
    expect(alertFor('Loja', 'question')).toEqual({
      title: 'Crowd Control',
      body: 'Loja: o agente fez uma pergunta.',
    });
  });

  it('a question, a permission and a block by the automatic mode have different reasons', () => {
    expect(reasonOfAttention({ kind: 'question' })).toBe('question');
    expect(reasonOfAttention({ kind: 'permission' })).toBe('permission');
    expect(reasonOfAttention({ kind: 'permission', origin: 'auto_denied' })).toBe('auto_denied');
  });
});

describe('system alerter', () => {
  it('outside macOS it stays silent instead of failing', () => {
    expect(createSystemAlerter('linux')).toBe(silentAlerter);
  });
});
