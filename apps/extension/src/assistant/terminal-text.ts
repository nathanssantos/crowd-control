const PASTE_START = '\u001b[200~';
const PASTE_END = '\u001b[201~';
const ENTER = '\r';
const NEWLINE = 0x0a;
const TAB = 0x09;
const FIRST_PRINTABLE = 0x20;
const DELETE = 0x7f;
const LAST_C1_CONTROL = 0x9f;

function isControlCharacter(code: number): boolean {
  if (code === NEWLINE || code === TAB) return false;
  return code < FIRST_PRINTABLE || (code >= DELETE && code <= LAST_C1_CONTROL);
}

function withoutControlCharacters(text: string): string {
  let plain = '';
  for (const character of text) {
    if (!isControlCharacter(character.codePointAt(0) ?? 0)) plain += character;
  }
  return plain;
}

export function pastedText(text: string, options: { submit: boolean }): string {
  return `${PASTE_START}${withoutControlCharacters(text)}${PASTE_END}${options.submit ? ENTER : ''}`;
}

export function typedCommandText(command: { text: string; submit?: boolean }): string {
  return pastedText(command.text, { submit: command.submit !== false });
}
