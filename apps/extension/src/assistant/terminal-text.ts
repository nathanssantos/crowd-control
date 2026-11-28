const PASTE_START = '\u001b[200~';
const PASTE_END = '\u001b[201~';
const ENTER = '\r';
const ESCAPE = '\u001b';

export function pastedText(text: string, options: { submit: boolean }): string {
  const plain = text.replaceAll(ESCAPE, '');
  return `${PASTE_START}${plain}${PASTE_END}${options.submit ? ENTER : ''}`;
}
