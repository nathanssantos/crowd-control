import { describe, expect, it } from 'vitest';
import { parseVoiceLine } from './voiceProtocol.ts';

describe('lines from the voice process', () => {
  it('a known event is typed', () => {
    expect(
      parseVoiceLine('{"event":"audio.capture","at":1,"data":{"connected":true,"path":"/x"}}'),
    ).toEqual({
      kind: 'event',
      event: { name: 'audio.capture', at: 1, data: { connected: true } },
    });
  });

  it('an utterance carries the corrected text as its text', () => {
    const line = JSON.stringify({
      event: 'utterance',
      at: 1,
      data: {
        id: 'u',
        text: 'faz o merge',
        rawText: 'faz o mérgi',
        corrections: [{ heard: 'mérgi', term: 'merge', rule: 'phonetic' }],
        source: 'pushToTalk',
        audioStartAt: 1,
        audioEndAt: 2,
        overlappedOwnSpeech: false,
        model: 'large',
      },
    });
    const parsed = parseVoiceLine(line);
    expect(parsed).toMatchObject({ kind: 'event', event: { data: { text: 'faz o merge' } } });
  });

  it('a wake phrase said alone, which the voice process sends with a null utterance id, is typed', () => {
    const line = JSON.stringify({
      event: 'wake',
      at: 1_000,
      data: {
        phrase: 'ei Vega',
        text: 'Ei, Vega.',
        heard: 'ei vega',
        confidence: 0.9,
        source: 'wake',
        audioStartAt: 500,
        audioEndAt: 1_000,
        overAssistant: false,
        utteranceId: null,
        awaitingRequestUntil: 9_000,
      },
    });
    expect(parseVoiceLine(line)).toMatchObject({
      kind: 'event',
      event: { name: 'wake', data: { phrase: 'ei Vega', utteranceId: null } },
    });
  });

  it('a wake.heard thrown away before any transcription is typed with no text', () => {
    const line = JSON.stringify({
      event: 'wake.heard',
      at: 3,
      data: {
        outcome: 'tooLittleVoice',
        text: null,
        lonePhraseText: null,
        seconds: 0.4,
        audioStartAt: 1,
        audioEndAt: 2,
      },
    });
    expect(parseVoiceLine(line)).toMatchObject({
      kind: 'event',
      event: { name: 'wake.heard', data: { outcome: 'tooLittleVoice', text: null } },
    });
  });

  it('wake diagnostics that turned themselves off are typed', () => {
    expect(
      parseVoiceLine(
        '{"event":"wake.diagnostics","at":1,"data":{"enabled":false,"reason":"expired"}}',
      ),
    ).toEqual({
      kind: 'event',
      event: { name: 'wake.diagnostics', at: 1, data: { enabled: false } },
    });
  });

  it.each([
    ['not json', 'the line is not JSON'],
    ['{"event":"speak.sentence","at":1,"data":{}}', "event 'speak.sentence' is not used"],
    [
      '{"event":"wake","at":1,"data":{"phrase":3}}',
      "event 'wake' does not match the voice protocol",
    ],
    ['{"hello":1}', 'the line is neither a response nor an event'],
  ])('%s is ignored with a reason', (line, reason) => {
    expect(parseVoiceLine(line)).toEqual({ kind: 'ignored', reason });
  });

  it('a success and a failure keep their id', () => {
    expect(parseVoiceLine('{"id":"v1","ok":true,"result":{"id":"s1"}}')).toEqual({
      kind: 'response',
      id: 'v1',
      result: { id: 's1' },
    });
    expect(
      parseVoiceLine('{"id":"v2","ok":false,"error":{"code":"ptt.notOpen","message":"m"}}'),
    ).toEqual({
      kind: 'failure',
      id: 'v2',
      code: 'ptt.notOpen',
      message: 'm',
    });
  });
});
