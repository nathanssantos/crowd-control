import { describe, expect, it } from 'vitest';
import { folded, interruptionOf, wakePhraseIsShort } from './phrases.ts';

const PHRASES = {
  wakePhrases: ['ei Case', 'ô Case'],
  stopPhrases: ['para', 'chega', 'quieto', 'silêncio'],
  closingPhrases: ['valeu', 'tchau', 'pode dormir', 'era isso'],
};

describe('what the person said over the assistant', () => {
  it('accents, case and punctuation are folded before matching', () => {
    expect(folded('  SILÊNCIO, já!  ')).toBe('silencio ja');
  });

  it.each([
    ['para', 'stop'],
    ['Chega!', 'stop'],
    ['silencio', 'stop'],
    ['Silêncio.', 'stop'],
    ['ei Case, para', 'stop'],
    ['Ô, Case!', 'wake'],
    ['cancela', 'cancel'],
    ['Ei Case, cancela isso', 'cancel'],
    ['fica quieto', 'quiet'],
    ['pode falar', 'voice_back'],
    ['manda para o canal', 'request'],
    ['Valeu!', 'close'],
    ['Ei Case, pode dormir', 'close'],
    ['...', 'noise'],
    ['', 'noise'],
  ] as const)('"%s" is %s', (text, kind) => {
    expect(interruptionOf(text, PHRASES)).toBe(kind);
  });

  it('a stop phrase the person removed from the list is a request', () => {
    expect(interruptionOf('chega', { ...PHRASES, stopPhrases: ['para'] })).toBe('request');
  });

  it('"quieto" alone stops the voice, "fica quieto" turns the silent mode on', () => {
    expect(interruptionOf('quieto', PHRASES)).toBe('stop');
    expect(interruptionOf('fica quieto', PHRASES)).toBe('quiet');
  });
});

describe('a wake phrase that is too short', () => {
  it.each([
    ['Case', true],
    ['ô', true],
    ['ei Case', false],
    ['ô TARDE', false],
  ])('"%s" short: %s', (phrase, short) => {
    expect(wakePhraseIsShort(phrase)).toBe(short);
  });

  it('two words with one syllable between them are still short', () => {
    expect(wakePhraseIsShort('ts ps')).toBe(true);
  });
});
