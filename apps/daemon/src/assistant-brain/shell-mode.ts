const SHELL_MODE_MARK = '!';

export const SHELL_MODE_REFUSED =
  'O texto começa com "!", que abre o modo shell do Claude Code e roda um comando. Nada foi digitado. Escreva o pedido sem o "!" no começo.';

export function opensShellMode(text: string): boolean {
  return text.trimStart().startsWith(SHELL_MODE_MARK);
}
