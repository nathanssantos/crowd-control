import { SpokenSummaryTimedOut } from '@crowd-control/assistant-brain';
import { describe, expect, it } from 'vitest';
import { answeredInTheTerminal } from './service-speech.ts';
import {
  acceptedSummary,
  immediateFinalAnswer,
  namesPartOfAList,
  questionToTheOwner,
  SPOKEN_BUDGET,
  SPOKEN_CEILING,
  spokenFallback,
  spokenPart,
  summarizedFinalAnswer,
  SUMMARY_LENGTH_LIMIT,
  SUMMARY_MAX_WORDS,
  summaryReason,
  summaryWordLimit,
  WHOLE_ANSWER_LENGTH,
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

const REAL_LIST_ANSWER = [
  'Combinado, e anotei como regra. A cada frente que terminar, eu junto na integração na hora, e a cada prova que passar, levo para a sua extensão, em levas pequenas.',
  '',
  'O que já está pronto e esperando para ir para você:',
  '- o Nina se ligando sozinho à conversa;',
  '- o diagnóstico do "Ei, Nina";',
  '- os botões de escuta;',
  '- a fila de fala enquanto eu penso;',
  '- o fim do "o resto está na tela";',
  '- a saída do quadro azul;',
  '- o tamanho de letra.',
  '',
  'Só falta um conserto, o teste que a fila de fala quebrou, que um agente está terminando. Enquanto isso, já rodo o portão nessa leva, para achar cedo qualquer outro problema. Quando o conserto chegar, rodo o resto da prova, te peço o teclado para a prova do VS Code e levo tudo para você. Aí sim vai dar para recarregar o VS Code.',
].join('\n');

const REAL_LIST_SPOKEN =
  'Combinado, e anotei como regra. A cada frente que terminar, eu junto na integração na hora, e a cada prova que passar, levo para a sua extensão, em levas pequenas. O que já está pronto e esperando para ir para você: o Nina se ligando sozinho à conversa. o diagnóstico do "Ei, Nina". os botões de escuta. a fila de fala enquanto eu penso. o fim do "o resto está na tela". a saída do quadro azul. o tamanho de letra.';

const OPENING_PARAGRAPH =
  'Terminei a rodada de revisão e juntei o que os revisores acharam em uma lista só, separando o que era defeito de verdade do que era gosto. Rodei os testes do pacote que mudou e todos passaram, e a lista de dependências também ficou limpa.';

const NUMBERED_STEPS = [
  '1. Junto a frente da fila de fala na integração.',
  '2. Rodo o portão inteiro uma vez, no estado final.',
  '3. Rodo a prova das telas no navegador.',
  '4. Peço o teclado e rodo a prova do VS Code.',
  '5. Levo a versão para a sua extensão.',
].join('\n');

describe('the spoken answer when no summary is made: a block is spoken whole or not at all', () => {
  it('the real seven-item answer is spoken with its lead and all seven items, and stops before the next paragraph', () => {
    expect(spokenFallback(REAL_LIST_ANSWER)).toEqual({ text: REAL_LIST_SPOKEN, leftOut: true });
  });

  it('list items that end in a semicolon or a comma read as sentences, never with ";." or ",."', () => {
    const commaList = ['Mudei três coisas:', '- o título,', '- a cor,', '- o ícone.'].join('\n');
    expect(spokenFallback(commaList).text).toBe('Mudei três coisas: o título. a cor. o ícone.');
    expect(spokenFallback(REAL_LIST_ANSWER).text).not.toMatch(/[;,]\./u);
  });

  it('a numbered list that starts inside the budget is spoken to its last item, past the budget', () => {
    const part = spokenFallback(
      `${OPENING_PARAGRAPH}\n\n${NUMBERED_STEPS}\n\nDepois disso, recarrego.`,
    );
    expect(OPENING_PARAGRAPH.length).toBeLessThan(SPOKEN_BUDGET);
    expect(part.text.length).toBeGreaterThan(SPOKEN_BUDGET);
    expect(part.text).toBe(
      `${OPENING_PARAGRAPH} Junto a frente da fila de fala na integração. Rodo o portão inteiro uma vez, no estado final. Rodo a prova das telas no navegador. Peço o teclado e rodo a prova do VS Code. Levo a versão para a sua extensão.`,
    );
    expect(part.leftOut).toBe(true);
  });

  it('a block that starts after the budget is spent is left out whole, never started', () => {
    const longOpening = `${OPENING_PARAGRAPH} ${OPENING_PARAGRAPH}`;
    expect(longOpening.length).toBeGreaterThanOrEqual(SPOKEN_BUDGET);
    expect(spokenFallback(`${longOpening}\n\n${NUMBERED_STEPS}`)).toEqual({
      text: longOpening,
      leftOut: true,
    });
  });

  it('a block that would take the speech past the ceiling is left out whole, never started', () => {
    const longStep = `- ${'Rodo cada prova da leva com calma e anoto o tempo de cada uma '.repeat(6)}antes de seguir.`;
    const part = spokenFallback(`${OPENING_PARAGRAPH}\n\n${longStep}\n${longStep}`);
    expect(part).toEqual({ text: OPENING_PARAGRAPH, leftOut: true });
  });

  it('a first paragraph longer than the budget and under the ceiling is spoken whole', () => {
    expect(LONG_PARAGRAPH.length).toBeGreaterThan(SPOKEN_BUDGET);
    expect(LONG_PARAGRAPH.length).toBeLessThanOrEqual(SPOKEN_CEILING);
    expect(spokenFallback(LONG_PARAGRAPH)).toEqual({ text: LONG_PARAGRAPH.trim(), leftOut: false });
  });

  it('a first paragraph over the ceiling is cut at a sentence end inside the budget, never in the middle of a sentence', () => {
    const tooLong = LONG_PARAGRAPH.repeat(2);
    expect(tooLong.length).toBeGreaterThan(SPOKEN_CEILING);
    const part = spokenFallback(tooLong);
    expect(part.text.length).toBeLessThanOrEqual(SPOKEN_BUDGET);
    expect(part.text.endsWith('defeitos de verdade.')).toBe(true);
    expect(part.leftOut).toBe(true);
  });

  it('a first list over the ceiling, with nothing before its lead, is cut at the end of an item inside the budget', () => {
    const items = Array.from(
      { length: 20 },
      (_, index) =>
        `- O item ${String(index + 1)} foi revisado e ficou como estava antes da revisão`,
    );
    const answer = ['Revisei a lista inteira:', ...items].join('\n');
    expect(answer.length).toBeGreaterThan(SPOKEN_CEILING);
    const part = spokenFallback(answer);
    expect(part.text.length).toBeLessThanOrEqual(SPOKEN_BUDGET);
    expect(part.text.startsWith('Revisei a lista inteira: O item 1 foi revisado')).toBe(true);
    expect(part.text.endsWith('antes da revisão.')).toBe(true);
    expect(part.leftOut).toBe(true);
  });

  it('a list at the end is spoken whole with its lead, and the closing question is still spoken', () => {
    const answer = [
      OPENING_PARAGRAPH,
      '',
      'Antes de subir, falta você escolher uma das três saídas:',
      '- subir agora, com a prova que já passou;',
      '- esperar o conserto do teste da fila;',
      '- separar a fila em outra leva.',
      '',
      'Qual das três você prefere?',
    ].join('\n');
    expect(spokenFallback(answer)).toEqual({
      text: `${OPENING_PARAGRAPH} Antes de subir, falta você escolher uma das três saídas: subir agora, com a prova que já passou. esperar o conserto do teste da fila. separar a fila em outra leva. Qual das três você prefere?`,
      leftOut: false,
    });
  });

  it('a sentence that leads into a list with a colon is never spoken without what follows it', () => {
    const part = spokenFallback(TWO_AGENTS_ANSWER);
    expect(part.text).toBe(
      'Combinado, a gente toca por voz daqui para frente. Coloquei dois agentes para trabalhar ao mesmo tempo: Um revisa o PR 482 e me devolve os achados. Outro roda os testes do serviço em apps/daemon. Quando os dois voltarem, te conto o resultado.',
    );
    expect(part.leftOut).toBe(false);
    expect(part.text).not.toMatch(/:$/u);
  });

  it('when the list after a colon goes past the ceiling, the lead sentence is left out with it, never spoken alone', () => {
    const items = Array.from(
      { length: 30 },
      (_, index) => `- O agente ${String(index + 1)} revisa um arquivo do PR.`,
    );
    const answer = [
      'Combinado, a gente toca por voz daqui para frente. Coloquei trinta agentes para trabalhar ao mesmo tempo:',
      '',
      ...items,
    ].join('\n');
    expect(answer.length).toBeGreaterThan(SPOKEN_CEILING);
    expect(spokenFallback(answer)).toEqual({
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

  it('a quote is one block, read without its marks', () => {
    expect(
      spokenFallback('O erro dizia:\n\n> o teste da fila\n> passou do tempo.\n\nCorrigi a espera.'),
    ).toEqual({
      text: 'O erro dizia: o teste da fila passou do tempo. Corrigi a espera.',
      leftOut: false,
    });
  });

  it('a question to the owner at the end is always spoken, even when what comes before it does not fit', () => {
    const part = spokenFallback(`${LONG_PARAGRAPH.repeat(2)}\n\nPosso subir a branch?`);
    expect(part.text.endsWith('Posso subir a branch?')).toBe(true);
    expect(part.leftOut).toBe(true);
    expect(questionToTheOwner(HOOK_WAIT_ANSWER)).toBe('Quer que eu abra a conversa agora?');
    expect(questionToTheOwner('Por que falhou? Porque o teste mudou.\n\nCorrigi.')).toBeNull();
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
    const speech = { language: 'pt-BR' as const, canSummarize: true };
    expect(immediateFinalAnswer(short, speech)).toEqual({ text: short, leftOut: false });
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

  it('a summary that names only some items of a list is refused; one that sums the list up or names every item is kept', () => {
    const answered = { answer: REAL_LIST_ANSWER, language: 'pt-BR' as const };
    const partial =
      'Combinado, vou juntando cada frente. Já estão prontos o Nina se ligando sozinho à conversa, o diagnóstico do Ei, Nina e os botões de escuta.';
    const summedUp =
      'Combinado, vou juntando cada frente e levando para a sua extensão. Sete melhorias da voz e da tela já estão prontas, e falta um conserto antes de recarregar.';
    const everyItem = `Já estão prontos ${REAL_LIST_SPOKEN.slice(REAL_LIST_SPOKEN.indexOf(': ') + 2)}`;
    const oneExample =
      'Sete melhorias já estão prontas, como os botões de escuta, e falta um conserto antes de recarregar.';
    expect(namesPartOfAList(partial, REAL_LIST_ANSWER)).toBe(true);
    expect(acceptedSummary({ spoken: partial, leftOut: true }, answered)).toBeNull();
    for (const kept of [summedUp, everyItem, oneExample]) {
      expect(acceptedSummary({ spoken: kept, leftOut: true }, answered)).toEqual({
        text: kept,
        leftOut: true,
      });
    }
  });

  it.each([
    ['timeout', () => Promise.reject(new SpokenSummaryTimedOut(new Promise(() => undefined)))],
    ['failed', () => Promise.reject(new Error('no model'))],
    ['unreadable', () => Promise.resolve(null)],
    ['too_long', () => Promise.resolve({ spoken: 'Corrigi a espera. '.repeat(40), leftOut: true })],
    [
      'partial_list',
      () =>
        Promise.resolve({
          spoken:
            'Já estão prontos o Nina se ligando sozinho à conversa, o diagnóstico do Ei, Nina e os botões de escuta.',
          leftOut: true,
        }),
    ],
  ])(
    'a summary not used for %s leaves its reason and duration in the log, never the answer, and the fallback is spoken',
    async (reason, summarize) => {
      const warnings: string[] = [];
      const clock = [5000, 13004];
      const part = await summarizedFinalAnswer(REAL_LIST_ANSWER, {
        language: 'pt-BR',
        summarize,
        warn: (message) => warnings.push(message),
        now: () => clock.shift() ?? 0,
      });
      expect(part).toEqual(spokenFallback(REAL_LIST_ANSWER));
      expect(warnings).toEqual([`spoken summary not used: ${reason} after 8004 ms`]);
      expect(warnings.join(' ')).not.toContain('Nina');
    },
  );

  it('a summary that times out logs when its late reply arrives, or that it gave nothing', async () => {
    const warnings: string[] = [];
    const speech = (lateArrivalMs: number | null) => ({
      language: 'pt-BR' as const,
      summarize: () => Promise.reject(new SpokenSummaryTimedOut(Promise.resolve(lateArrivalMs))),
      warn: (message: string) => warnings.push(message),
    });
    await summarizedFinalAnswer(REAL_LIST_ANSWER, speech(9412.4));
    await summarizedFinalAnswer(REAL_LIST_ANSWER, speech(null));
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    expect(warnings.filter((message) => !message.startsWith('spoken summary not used'))).toEqual([
      'spoken summary arrived late, after 9412 ms',
      'spoken summary gave nothing after its wait',
    ]);
  });
});

const REWORDED_ANSWER = [
  'Ainda está em investigação. A frente do tom de pergunta não mandou relatório, então ainda não sei se ela achou a causa nem qual é a solução. Ela parou só para esperar uma tarefa própria em segundo plano, provavelmente a geração dos áudios de teste ou a medição do tom. Assim que ela voltar, te conto o que achou: onde o "?" se perde e se dá para corrigir direto, ou se alguma voz não tem entonação de pergunta e você vai ter que escolher.',
  '',
  '**Etapa:** duas frentes em construção no Crowd Control, o acompanhamento das respostas e o tom de pergunta. Falta as duas voltarem.',
].join('\n');

const REWORDED_ANSWER_SPOKEN =
  'Ainda está em investigação. A frente do tom de pergunta não mandou relatório, então ainda não sei se ela achou a causa nem qual é a solução. Ela parou só para esperar uma tarefa própria em segundo plano, provavelmente a geração dos áudios de teste ou a medição do tom. Assim que ela voltar, te conto o que achou: onde o "?" se perde e se dá para corrigir direto, ou se alguma voz não tem entonação de pergunta e você vai ter que escolher. Etapa: duas frentes em construção no Crowd Control, o acompanhamento das respostas e o tom de pergunta. Falta as duas voltarem.';

const LONG_REPORT = [
  'Terminei a rodada de revisão e juntei o que os revisores acharam em uma lista só, separando o que era defeito de verdade do que era gosto pessoal de quem revisou.',
  '',
  'Corrigi os quatro defeitos: a espera do gancho de parada, o corte da fala no meio da lista, o aviso que repetia duas vezes e o botão de escuta que ficava aceso depois do fim.',
  '',
  'Rodei os testes do pacote que mudou e todos passaram. A lista de dependências também ficou limpa, e o portão inteiro fica para quando as outras frentes chegarem na integração.',
  '',
  'Enquanto isso, deixei anotado no card o que ficou de fora desta rodada: a troca do texto do aviso de espera e a medição do tempo de resposta com o microfone embutido, que pede uma sessão sua.',
  '',
  'Também conferi o registro do serviço depois da troca, e nenhuma resposta caiu na fala de reserva durante a última hora de uso.',
  '',
  'Falta você testar por voz quando eu levar a versão para a sua extensão, ainda hoje à tarde.',
].join('\n');

const LONG_REPORT_PARAGRAPHS = LONG_REPORT.split('\n').filter((line) => line !== '');

const LONG_WORDS = `${'reconfiguração '.repeat(60)}fim.`;

const THREE_PARAGRAPHS = [
  'Terminei a revisão do fluxo de importação de estudos e o caminho principal está certo do começo ao fim, da escolha do arquivo até a confirmação, sem nenhum defeito que impeça a entrega combinada para hoje à tarde.',
  '',
  'Achei dois pontos menores no texto da tela de confirmação, um título longo demais e um botão com o verbo errado, e os dois já estão anotados no card para a próxima rodada de ajustes da tela.',
  '',
  'O diagnóstico da conexão em tempo real mostrou que ela cai quando o servidor reinicia e volta sozinha em poucos segundos.',
].join('\n');

const MESSAGE_IN_A_FENCE = [
  'Mande isto na outra janela:',
  '',
  '```',
  'Deste lado, o vigia também acompanha essa sessão. Quando ela ficar parada e sem subagentes, e os portões passarem, eu aviso por aqui e sigo com a entrega, sem precisar de mais nada seu.',
  '```',
].join('\n');

describe('only a long or structure-led answer goes to the model; the rest is spoken as it is', () => {
  const portuguese = { language: 'pt-BR' as const, canSummarize: true };

  it('an answer of a few paragraphs under the limit is spoken whole at once, never reworded at its own length', () => {
    expect(REWORDED_ANSWER_SPOKEN.length).toBeGreaterThan(SPOKEN_BUDGET);
    expect(REWORDED_ANSWER_SPOKEN.length).toBeLessThanOrEqual(WHOLE_ANSWER_LENGTH);
    expect(summaryReason(REWORDED_ANSWER, 'pt-BR')).toBeNull();
    expect(immediateFinalAnswer(REWORDED_ANSWER, portuguese)).toEqual({
      text: REWORDED_ANSWER_SPOKEN,
      leftOut: false,
    });
  });

  it('every paragraph of an answer under the limit is spoken, even past the budget of the cut', () => {
    const spoken = immediateFinalAnswer(THREE_PARAGRAPHS, { ...portuguese, canSummarize: false });
    expect(spoken?.text).toContain('volta sozinha em poucos segundos.');
    expect(spokenFallback(THREE_PARAGRAPHS).text).not.toContain('volta sozinha');
  });

  it('an answer under the limit is cleaned without a model: headings, tables, code, links and marks never read', () => {
    expect(summaryReason(HOOK_WAIT_ANSWER, 'pt-BR')).toBeNull();
    expect(immediateFinalAnswer(HOOK_WAIT_ANSWER, portuguese)).toEqual({
      text: 'Passei para o agente. Com a cara parada, nada muda. O problema era a espera do gancho de parada: ele cortava a resposta antes do fim. Subi a espera para dois segundos em terminal-brain.ts e o agente confirmou que a fala agora chega inteira. Falta você testar por voz. Quer que eu abra a conversa agora?',
      leftOut: true,
    });
    const linked =
      'Mudei o arquivo [config.ts](https://github.com/acme/repo/blob/main/config.ts) e veja https://example.com/x.';
    expect(immediateFinalAnswer(linked, portuguese)).toEqual({
      text: 'Mudei o arquivo config.ts e veja.',
      leftOut: true,
    });
  });

  it('an answer whose spoken prose passes the limit goes to the model', () => {
    expect(summaryReason(LONG_REPORT, 'pt-BR')).toBe('long');
    expect(immediateFinalAnswer(LONG_REPORT, portuguese)).toBeNull();
  });

  it('the limit is 900 characters of prose: at 900 the answer is spoken whole, at 901 it goes to the model', () => {
    const atTheLimit = `${'palavra '.repeat(112)}fim.`;
    const pastTheLimit = `${'palavra '.repeat(112)}fins.`;
    expect(atTheLimit).toHaveLength(WHOLE_ANSWER_LENGTH);
    expect(summaryReason(atTheLimit, 'pt-BR')).toBeNull();
    expect(immediateFinalAnswer(atTheLimit, portuguese)).toEqual({
      text: atTheLimit,
      leftOut: false,
    });
    expect(summaryReason(pastTheLimit, 'pt-BR')).toBe('long');
    expect(immediateFinalAnswer(pastTheLimit, portuguese)).toBeNull();
  });

  it('an answer between 600 and 900 characters of prose is read whole, every paragraph of it', () => {
    const between = LONG_REPORT_PARAGRAPHS.slice(0, 4).join('\n\n');
    const spoken = immediateFinalAnswer(between, portuguese);
    expect(spoken?.text.length).toBeGreaterThan(600);
    expect(spoken).toEqual({ text: LONG_REPORT_PARAGRAPHS.slice(0, 4).join(' '), leftOut: false });
  });

  it('an answer made mostly of code or a table goes to the model, which can say what it holds', () => {
    expect(summaryReason(MESSAGE_IN_A_FENCE, 'pt-BR')).toBe('structure');
    expect(summaryReason('```\nls -la\n```', 'pt-BR')).toBe('structure');
    expect(immediateFinalAnswer(MESSAGE_IN_A_FENCE, portuguese)).toBeNull();
  });

  it('an answer in another language goes to the model, which speaks it in the voice language', () => {
    expect(summaryReason('The deploy is green and the tests passed.', 'pt-BR')).toBe(
      'other_language',
    );
  });

  it('a long answer asks for at most half its words, and never more than the spoken cap', () => {
    expect(summaryReason(LONG_WORDS, 'pt-BR')).toBe('long');
    expect(summaryWordLimit(LONG_WORDS, 'long')).toBe(31);
    expect(summaryWordLimit(LONG_REPORT, 'long')).toBe(SUMMARY_MAX_WORDS);
    expect(summaryWordLimit(MESSAGE_IN_A_FENCE, 'structure')).toBe(SUMMARY_MAX_WORDS);
  });

  it('the word limit travels with the answer to the model', async () => {
    const asked: unknown[] = [];
    await summarizedFinalAnswer(LONG_REPORT, {
      language: 'pt-BR',
      summarize: (request) => {
        asked.push(request);
        return Promise.resolve({ spoken: 'Corrigi os quatro defeitos da revisão.', leftOut: true });
      },
    });
    expect(asked).toEqual([
      { answer: LONG_REPORT, language: 'pt-BR', maxWords: SUMMARY_MAX_WORDS },
    ]);
  });

  it('a summary of a long answer that is not much shorter than it is refused, logged, and the cut is spoken', async () => {
    const warnings: string[] = [];
    const clock = [1000, 6200];
    const reworded = LONG_REPORT_PARAGRAPHS.slice(1).join(' ');
    const part = await summarizedFinalAnswer(LONG_REPORT, {
      language: 'pt-BR',
      summarize: () => Promise.resolve({ spoken: reworded, leftOut: true }),
      warn: (message) => warnings.push(message),
      now: () => clock.shift() ?? 0,
    });
    expect(part).toEqual(spokenFallback(LONG_REPORT));
    expect(warnings).toEqual(['spoken summary not used: not_shorter after 5200 ms']);
  });

  it('a summary of a long answer that really condenses it is kept, and the log says its sizes and time, never its text', async () => {
    const warnings: string[] = [];
    const clock = [1000, 6200];
    const condensed =
      'Terminei a revisão e corrigi os quatro defeitos. Os testes passaram. Falta você testar por voz.';
    await expect(
      summarizedFinalAnswer(LONG_REPORT, {
        language: 'pt-BR',
        summarize: () => Promise.resolve({ spoken: condensed, leftOut: true }),
        warn: (message) => warnings.push(message),
        now: () => clock.shift() ?? 0,
      }),
    ).resolves.toEqual({ text: condensed, leftOut: true });
    expect(warnings).toEqual([
      'spoken summary used: long, 924 chars 174 words to 95 chars 16 words after 5200 ms',
    ]);
    expect(warnings.join(' ')).not.toContain('revisão');
  });

  it('a translation of a short answer is not refused for keeping its length', async () => {
    const translated = 'O deploy está verde e os testes passaram.';
    await expect(
      summarizedFinalAnswer('The deploy is green and the tests passed.', {
        language: 'pt-BR',
        summarize: () => Promise.resolve({ spoken: translated, leftOut: false }),
      }),
    ).resolves.toEqual({ text: translated, leftOut: false });
  });
});
