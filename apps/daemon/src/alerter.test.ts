import { describe, expect, it } from 'vitest';
import { alertFor, createSystemAlerter, silentAlerter } from './alerter.ts';

describe('alert text', () => {
  it('names the project and says what waits, without the content', () => {
    expect(alertFor('Loja', 'terminal')).toEqual({
      title: 'Crowd Control',
      body: 'Loja: uma sessão do terminal espera você.',
    });
    expect(alertFor('Loja', 'source').body).toBe(
      'Loja: há pendência nova nas suas revisões, cards ou loops.',
    );
  });
});

describe('system alerter', () => {
  it('outside macOS it stays silent instead of failing', () => {
    expect(createSystemAlerter('linux')).toBe(silentAlerter);
  });
});
