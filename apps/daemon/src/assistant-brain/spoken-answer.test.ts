import { describe, expect, it } from 'vitest';
import { restOnScreen } from './service-speech.ts';
import { SPOKEN_BUDGET, spokenPart } from './spoken-answer.ts';

describe('what is spoken of an answer written for a terminal', () => {
  it('a short answer is spoken whole', () => {
    expect(spokenPart('O build passou.', 0)).toEqual({ text: 'O build passou.', leftOut: false });
  });

  it('only the first paragraph is spoken, and the rest is said to be on the screen', () => {
    expect(spokenPart('O build passou.\n\nOs detalhes: três testes novos.', 0)).toEqual({
      text: 'O build passou.',
      leftOut: true,
    });
  });

  it('a long paragraph is cut at a sentence near the budget', () => {
    const sentence = 'Esta frase tem umas cinquenta letras para medir o corte. ';
    const part = spokenPart(sentence.repeat(12), 0);
    expect(part.text.length).toBeLessThanOrEqual(SPOKEN_BUDGET);
    expect(part.text.endsWith('.')).toBe(true);
    expect(part.leftOut).toBe(true);
  });

  it('a paragraph with no sentence end inside the budget is cut at its first sentence, or at the budget', () => {
    const long = `${'palavra '.repeat(80)}fim.`;
    expect(spokenPart(long, 0).text).toBe(long);
    const endless = 'palavra '.repeat(80);
    expect(spokenPart(endless, 0).text.length).toBeLessThanOrEqual(SPOKEN_BUDGET);
  });

  it('a code block, a table and a link address are never read', () => {
    const answer = [
      'Mudei o arquivo [config.ts](https://github.com/acme/repo/blob/main/config.ts) e veja https://example.com/x.',
      '```ts\nconst x = 1;\n```',
      '| a | b |\n| - | - |\n| 1 | 2 |',
    ].join('\n\n');
    const part = spokenPart(answer, 0);
    expect(part.text).toBe('Mudei o arquivo config.ts e veja');
    expect(part.text).not.toContain('https');
    expect(part.leftOut).toBe(true);
  });

  it('marks, bullets, headings and inline code read as plain words', () => {
    expect(spokenPart('## Pronto\n- o **build** passou com `pnpm gate`', 0).text).toBe(
      'Pronto o build passou com pnpm gate',
    );
  });

  it('an answer that is only code says nothing and leaves everything on the screen', () => {
    expect(spokenPart('```\nls\n```', 0)).toEqual({ text: '', leftOut: true });
  });

  it('once the budget is spent, the next block is left out', () => {
    expect(spokenPart('Mais uma coisa.', SPOKEN_BUDGET)).toEqual({ text: '', leftOut: true });
    expect(restOnScreen('pt-BR')).toBe('O resto está na tela.');
    expect(restOnScreen('en')).toBe('The rest is on the screen.');
  });
});
