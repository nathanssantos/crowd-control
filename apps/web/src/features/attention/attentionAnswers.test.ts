import { describe, expect, it } from 'vitest';
import { optionLabel } from './attentionAnswers.ts';

describe('label of an option the agent offers', () => {
  it.each([
    ['2 hours (Recommended)', '2 hours'],
    ['2 horas (Recomendado)', '2 horas'],
    ['Opção B (recomendada)', 'Opção B'],
    ['Merge now  (RECOMMENDED) ', 'Merge now'],
  ])('%s is recommended and reads as %s', (label, text) => {
    expect(optionLabel(label)).toEqual({ text, recommended: true });
  });

  it('a label without the mark at its end is shown as it came', () => {
    expect(optionLabel('2 hours')).toEqual({ text: '2 hours', recommended: false });
    expect(optionLabel('(Recommended) first')).toEqual({
      text: '(Recommended) first',
      recommended: false,
    });
  });

  it('a label that is only the mark is kept whole', () => {
    expect(optionLabel('(Recommended)')).toEqual({ text: '(Recommended)', recommended: false });
  });
});
