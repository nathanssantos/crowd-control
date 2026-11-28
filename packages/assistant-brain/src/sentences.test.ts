import { describe, expect, it } from 'vitest';
import { createSentenceCutter, cutSentences } from './sentences.ts';

function streamed(pieces: string[]): { during: string[][]; atEnd: string[] } {
  const cutter = createSentenceCutter();
  const during = pieces.map((piece) => cutter.push(piece));
  return { during, atEnd: cutter.flush() };
}

describe('cutting text into sentences', () => {
  it('a sentence is handed over as soon as it closes, while the rest still arrives', () => {
    const { during, atEnd } = streamed([
      'O build pas',
      'sou. Quer que eu ',
      'avise o time?',
      ' Pode deixar!',
    ]);
    expect(during).toEqual([[], ['O build passou.'], [], ['Quer que eu avise o time?']]);
    expect(atEnd).toEqual(['Pode deixar!']);
  });

  it('the end of a sentence waits for the next character, since it may be a number', () => {
    const cutter = createSentenceCutter();
    expect(cutter.push('A versão 1.')).toEqual([]);
    expect(cutter.push('5 saiu hoje de manhã. Depois')).toEqual([
      'A versão 1.5 saiu hoje de manhã.',
    ]);
  });

  it('the same cases as the voice lane splitter give the same sentences', () => {
    expect(cutSentences('O build passou. Quer que eu avise o time? Pode deixar!')).toEqual([
      'O build passou.',
      'Quer que eu avise o time?',
      'Pode deixar!',
    ]);
    expect(cutSentences('Pronto. O loop da loja voltou a rodar.')).toEqual([
      'Pronto. O loop da loja voltou a rodar.',
    ]);
    expect(cutSentences('A versão 1.5 saiu hoje de manhã.')).toEqual([
      'A versão 1.5 saiu hoje de manhã.',
    ]);
    expect(cutSentences('  O build\n passou.  ')).toEqual(['O build passou.']);
  });

  it('an abbreviation or an initial does not end a sentence', () => {
    expect(
      cutSentences('O Dr. Revisor olhou, p.ex. o módulo de contas. O plano B. Chega amanhã cedo.'),
    ).toEqual(['O Dr. Revisor olhou, p.ex. o módulo de contas.', 'O plano B. Chega amanhã cedo.']);
  });

  it('a number at the end of a sentence still ends it', () => {
    expect(cutSentences('Faltam só dois itens: o 7 e o 8. Depois disso acabou.')).toEqual([
      'Faltam só dois itens: o 7 e o 8.',
      'Depois disso acabou.',
    ]);
  });

  it('a list read aloud gives one sentence per item, with no bullet', () => {
    expect(
      cutSentences(
        'Três coisas esperam você:\n- a revisão do shop\n- o pipeline do hub\n1. o card SHOP-7 rejeitado',
      ),
    ).toEqual([
      'Três coisas esperam você:',
      'a revisão do shop',
      'o pipeline do hub',
      '1. o card SHOP-7 rejeitado',
    ]);
  });

  it('ellipses, doubled marks and closing quotes stay with their sentence', () => {
    expect(cutSentences('Bom… Ele disse “pronto.” Será?! Sim.')).toEqual([
      'Bom… Ele disse “pronto.”',
      'Será?! Sim.',
    ]);
  });

  it('a short sentence joins the next one instead of being spoken alone', () => {
    const cutter = createSentenceCutter();
    expect(cutter.push('Pronto. ')).toEqual([]);
    expect(cutter.push('Subiu a versão nova. ')).toEqual(['Pronto. Subiu a versão nova.']);
  });

  it('a short sentence left at the end is still handed over', () => {
    const cutter = createSentenceCutter();
    expect(cutter.push('Pronto. ')).toEqual([]);
    expect(cutter.flush()).toEqual(['Pronto.']);
    expect(cutter.flush()).toEqual([]);
  });

  it('clearing drops what was not handed over', () => {
    const cutter = createSentenceCutter();
    cutter.push('Pronto. Isto ainda não terminou');
    cutter.clear();
    expect(cutter.flush()).toEqual([]);
  });
});
