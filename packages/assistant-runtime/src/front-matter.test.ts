import { describe, expect, it } from 'vitest';
import { withBody, withFrontMatter } from './front-matter.ts';

const BYTE_ORDER_MARK = String.fromCharCode(0xfeff);

const FILE = [
  '---',
  'nome: Hub',
  'Voz: pm_alex   ',
  '# a note kept as it is',
  'humor: 75',
  '---',
  '',
  'Você é {nome}.',
  '',
  '---',
  'cor: azul',
  'Fim.  ',
].join('\n');

describe('changing the front matter of an assistant file', () => {
  it('replaces the value of a key it finds, and keeps every other byte', () => {
    expect(withFrontMatter(FILE, { humor: '40' })).toBe(FILE.replace('humor: 75', 'humor: 40'));
  });

  it('finds a key in any case and keeps the way it was written', () => {
    expect(withFrontMatter(FILE, { voz: 'pm_santa' })).toBe(
      FILE.replace('Voz: pm_alex   ', 'Voz: pm_santa'),
    );
  });

  it('adds a missing key at the end of the header, never in the body', () => {
    const changed = withFrontMatter(FILE, { cor: 'verde' });
    expect(changed).toBe(FILE.replace('humor: 75\n---', 'humor: 75\ncor: verde\n---'));
    expect(changed.endsWith('---\ncor: azul\nFim.  ')).toBe(true);
  });

  it('a file without a header gets one, and its text stays below untouched', () => {
    expect(withFrontMatter('Só o texto.\n', { nome: 'Hub' })).toBe(
      '---\nnome: Hub\n---\nSó o texto.\n',
    );
  });

  it('keeps the line breaks and the byte order mark of the file', () => {
    const windows = `${BYTE_ORDER_MARK}${FILE.replaceAll('\n', '\r\n')}`;
    expect(withFrontMatter(windows, { humor: '10' })).toBe(
      windows.replace('humor: 75', 'humor: 10'),
    );
  });

  it('no change gives the same text back', () => {
    expect(withFrontMatter(FILE, {})).toBe(FILE);
  });
});

describe('replacing the text of an assistant file', () => {
  it('keeps the header byte for byte and puts the new text after it', () => {
    expect(withBody(FILE, 'Novo texto.\nSegunda linha.')).toBe(
      [
        '---',
        'nome: Hub',
        'Voz: pm_alex   ',
        '# a note kept as it is',
        'humor: 75',
        '---',
        '',
        'Novo texto.',
        'Segunda linha.',
        '',
      ].join('\n'),
    );
  });

  it('keeps the byte order mark and the line breaks of the file', () => {
    const windows = `${BYTE_ORDER_MARK}---\r\nhumor: 75\r\n---\r\nVelho.\r\n`;
    expect(withBody(windows, 'Novo.\nOutro.')).toBe(
      `${BYTE_ORDER_MARK}---\r\nhumor: 75\r\n---\r\n\r\nNovo.\r\nOutro.\r\n`,
    );
  });

  it('a file with no header becomes only the text', () => {
    expect(withBody('Velho.', 'Novo.')).toBe('Novo.\n');
  });
});
