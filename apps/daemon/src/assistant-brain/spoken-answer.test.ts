import { describe, expect, it } from 'vitest';
import { answeredInTheTerminal, restOnScreen } from './service-speech.ts';
import {
  acceptedSummary,
  DIRECT_ANSWER_LENGTH,
  immediateFinalAnswer,
  questionToTheOwner,
  SPOKEN_BUDGET,
  spokenFallback,
  spokenPart,
  summarizedFinalAnswer,
  SUMMARY_LENGTH_LIMIT,
} from './spoken-answer.ts';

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

const TWO_AGENTS_ANSWER = [
  'Combinado, a gente toca por voz daqui para frente. Coloquei dois agentes para trabalhar ao mesmo tempo:',
  '',
  '- Um revisa o PR 482 e me devolve os achados.',
  '- Outro roda os testes do serviço em `apps/daemon`.',
  '',
  'Quando os dois voltarem, te conto o resultado.',
].join('\n');

const HOOK_WAIT_ANSWER = [
  'Passei para o agente. Com a cara parada, nada muda.',
  '',
  '## O que mudou',
  '',
  'O problema era a espera do gancho de parada: ele cortava a resposta antes do fim. Subi a espera para dois segundos em `terminal-brain.ts` e o agente confirmou que a fala agora chega inteira.',
  '',
  '| arquivo | linhas |',
  '| - | - |',
  '| terminal-brain.ts | 12 |',
  '',
  'Falta você testar por voz. Quer que eu abra a conversa agora?',
].join('\n');

const LONG_PARAGRAPH =
  'Revisei os pontos da revisão e corrigi os que eram defeitos de verdade. '.repeat(8);

describe('the spoken answer when no summary is made: whole thoughts only', () => {
  it('a sentence that leads into a list with a colon is never spoken without what follows it', () => {
    const part = spokenFallback(TWO_AGENTS_ANSWER);
    expect(part.text).toBe(
      'Combinado, a gente toca por voz daqui para frente. Coloquei dois agentes para trabalhar ao mesmo tempo: Um revisa o PR 482 e me devolve os achados. Outro roda os testes do serviço em apps/daemon. Quando os dois voltarem, te conto o resultado.',
    );
    expect(part.leftOut).toBe(false);
    expect(part.text).not.toMatch(/:$/u);
  });

  it('when the list after a colon does not fit, the lead sentence is left out with it, never spoken alone', () => {
    const longItem = `- ${'O primeiro revisa cada arquivo do PR com cuidado e anota os achados '.repeat(5)}antes de voltar.`;
    const part = spokenFallback(
      [
        'Combinado, a gente toca por voz daqui para frente. Coloquei dois agentes para trabalhar ao mesmo tempo:',
        '',
        longItem,
      ].join('\n'),
    );
    expect(part).toEqual({
      text: 'Combinado, a gente toca por voz daqui para frente.',
      leftOut: true,
    });
  });

  it('a lead sentence with no list after it ends as a sentence, not with a colon', () => {
    expect(spokenFallback('Coloquei dois agentes para trabalhar ao mesmo tempo:')).toEqual({
      text: 'Coloquei dois agentes para trabalhar ao mesmo tempo.',
      leftOut: false,
    });
  });

  it('whole paragraphs and whole list items are kept up to the budget, and what does not fit is said to be on the screen', () => {
    const items = Array.from(
      { length: 12 },
      (_, index) =>
        `- O item ${String(index + 1)} foi revisado e ficou como estava antes da revisão`,
    );
    const part = spokenFallback(['Revisei a lista inteira:', ...items].join('\n'));
    expect(part.text.length).toBeLessThanOrEqual(SPOKEN_BUDGET);
    expect(part.text.startsWith('Revisei a lista inteira: O item 1 foi revisado')).toBe(true);
    expect(part.text.endsWith('antes da revisão.')).toBe(true);
    expect(part.leftOut).toBe(true);
  });

  it('a question to the owner at the end is always spoken, even when what comes before it does not fit', () => {
    const part = spokenFallback(`${LONG_PARAGRAPH}\n\nPosso subir a branch?`);
    expect(part.text.endsWith('Posso subir a branch?')).toBe(true);
    expect(part.leftOut).toBe(true);
    expect(questionToTheOwner(HOOK_WAIT_ANSWER)).toBe('Quer que eu abra a conversa agora?');
    expect(questionToTheOwner('Por que falhou? Porque o teste mudou.\n\nCorrigi.')).toBeNull();
  });

  it('a first paragraph longer than the budget is cut at a sentence end, never in the middle of a sentence', () => {
    const part = spokenFallback(LONG_PARAGRAPH);
    expect(part.text.length).toBeLessThanOrEqual(SPOKEN_BUDGET);
    expect(part.text.endsWith('defeitos de verdade.')).toBe(true);
    expect(part.leftOut).toBe(true);
  });

  it('headings, tables and code are left on the screen, and the rest is read as plain words', () => {
    expect(spokenFallback(HOOK_WAIT_ANSWER)).toEqual({
      text: 'Passei para o agente. Com a cara parada, nada muda. O problema era a espera do gancho de parada: ele cortava a resposta antes do fim. Subi a espera para dois segundos em terminal-brain.ts e o agente confirmou que a fala agora chega inteira. Falta você testar por voz. Quer que eu abra a conversa agora?',
      leftOut: true,
    });
  });
});

describe('the summary made for the voice', () => {
  const answered = { answer: HOOK_WAIT_ANSWER, language: 'pt-BR' as const };

  it('is read as plain words, and keeps the flag of what it left out', () => {
    expect(
      acceptedSummary(
        { spoken: 'Corrigi a **espera** da parada. Quer que eu abra a conversa?', leftOut: true },
        answered,
      ),
    ).toEqual({ text: 'Corrigi a espera da parada. Quer que eu abra a conversa?', leftOut: true });
  });

  it.each([
    ['no summary', null],
    ['an empty one', { spoken: '``` ```', leftOut: false }],
    [
      'one too long to be short',
      { spoken: `${'Corrigi a espera. '.repeat(SUMMARY_LENGTH_LIMIT / 10)}Abro?`, leftOut: false },
    ],
    [
      'one in another language',
      { spoken: 'I fixed the wait and it is working now. Should I open it?', leftOut: false },
    ],
    [
      'one that drops the question the answer asks',
      { spoken: 'Corrigi a espera da parada.', leftOut: true },
    ],
  ])('%s is refused', (_case, summary) => {
    expect(acceptedSummary(summary, answered)).toBeNull();
  });

  it('a short answer with nothing left out is spoken whole at once, with no summary', () => {
    const short = 'O deploy está verde. Os testes passaram. Detalhes no terminal.';
    expect(short.length).toBeLessThanOrEqual(DIRECT_ANSWER_LENGTH);
    const speech = { language: 'pt-BR' as const, canSummarize: true };
    expect(immediateFinalAnswer(short, speech)).toEqual({ text: short, leftOut: false });
    expect(immediateFinalAnswer(HOOK_WAIT_ANSWER, speech)).toBeNull();
    expect(immediateFinalAnswer('The deploy is green and the tests passed.', speech)).toBeNull();
  });

  it('a failed or refused summary falls back to whole thoughts, or to the fixed line for another language', async () => {
    const failing = () => Promise.reject(new Error('no model'));
    const throwing = () => {
      throw new Error('no model');
    };
    await expect(
      summarizedFinalAnswer(TWO_AGENTS_ANSWER, { language: 'pt-BR', summarize: failing }),
    ).resolves.toEqual(spokenFallback(TWO_AGENTS_ANSWER));
    await expect(
      summarizedFinalAnswer('The deploy is green and the tests passed. I will watch it.', {
        language: 'pt-BR',
        summarize: throwing,
      }),
    ).resolves.toEqual({ text: answeredInTheTerminal('pt-BR'), leftOut: false });
  });
});
