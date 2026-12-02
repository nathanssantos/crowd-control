import { describe, expect, it } from 'vitest';
import { typedCommandText } from './terminal-text.ts';

const PASTE_START = '\u001b[200~';
const PASTE_END = '\u001b[201~';
const ENTER = '\r';

describe('the text a typing command sends to the terminal', () => {
  it('is pasted and submitted with Enter by default', () => {
    expect(typedCommandText({ text: 'roda os testes' })).toBe(
      `${PASTE_START}roda os testes${PASTE_END}${ENTER}`,
    );
  });

  it('is pasted and left in the input box, without Enter, when it must not be submitted', () => {
    expect(typedCommandText({ text: 'roda os testes /tmp/a.png', submit: false })).toBe(
      `${PASTE_START}roda os testes /tmp/a.png${PASTE_END}`,
    );
  });

  it('never carries a control character that could submit it', () => {
    expect(typedCommandText({ text: 'linha\r\u0003fim', submit: false })).toBe(
      `${PASTE_START}linhafim${PASTE_END}`,
    );
  });
});
