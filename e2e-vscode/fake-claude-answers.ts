export const FAKE_MODEL = 'claude-opus-5-5';
export const SLOW_WORD = 'devagar';

const SENTENCE_ENDINGS = new Set(['.', '?', '!']);

function withoutFinalMarks(text: string): string {
  let end = text.length;
  while (end > 0 && SENTENCE_ENDINGS.has(text.charAt(end - 1))) end -= 1;
  return text.slice(0, end);
}

export function fakeAnswerTo(prompt: string): string {
  return `Pronto: ${withoutFinalMarks(prompt)}. O detalhe fica na tela.`;
}
