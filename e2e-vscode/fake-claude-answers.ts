export const FAKE_MODEL = 'claude-opus-5-5';
export const SLOW_WORD = 'devagar';

export function fakeAnswerTo(prompt: string): string {
  return `Pronto: ${prompt.replace(/[.?!]+$/u, '')}. O detalhe fica na tela.`;
}
