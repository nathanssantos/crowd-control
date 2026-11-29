import { describe, expect, it } from 'vitest';
import { encodeRequest, LineDecoder } from './framing.ts';

describe('line framing', () => {
  it('a line split across reads comes out whole', () => {
    const decoder = new LineDecoder();
    expect(decoder.push(Buffer.from('{"a":'))).toEqual([]);
    expect(decoder.push(Buffer.from('1}\n'))).toEqual([{ kind: 'line', text: '{"a":1}' }]);
  });

  it('several lines in one read come out in order, without blank lines or carriage returns', () => {
    const decoder = new LineDecoder();
    expect(decoder.push(Buffer.from('a\n\nb\r\nc'))).toEqual([
      { kind: 'line', text: 'a' },
      { kind: 'line', text: 'b' },
    ]);
    expect(decoder.push(Buffer.from('\n'))).toEqual([{ kind: 'line', text: 'c' }]);
  });

  it('a character split between two reads is decoded once whole', () => {
    const decoder = new LineDecoder();
    const bytes = Buffer.from('ação\n');
    expect(decoder.push(bytes.subarray(0, 2))).toEqual([]);
    expect(decoder.push(bytes.subarray(2))).toEqual([{ kind: 'line', text: 'ação' }]);
  });

  it('an overlong line is reported once and the next line still arrives', () => {
    const decoder = new LineDecoder(8);
    expect(decoder.push(Buffer.from('0123456789'))).toEqual([{ kind: 'overflow' }]);
    expect(decoder.push(Buffer.from('more\nok\n'))).toEqual([{ kind: 'line', text: 'ok' }]);
  });

  it('an overlong line that ends in the same read is reported as overflow', () => {
    const decoder = new LineDecoder(4);
    expect(decoder.push(Buffer.from('0123456\nok\n'))).toEqual([
      { kind: 'overflow' },
      { kind: 'line', text: 'ok' },
    ]);
  });

  it('a request is one JSON line with id, command and params', () => {
    const line = encodeRequest({ id: 'c1', command: 'play.duck', params: { level: 0.5 } });
    expect(line.endsWith('\n')).toBe(true);
    expect(JSON.parse(line)).toEqual({ id: 'c1', command: 'play.duck', params: { level: 0.5 } });
  });
});
