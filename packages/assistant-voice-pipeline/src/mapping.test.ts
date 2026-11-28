import { describe, expect, it } from 'vitest';
import { holderOf, isoFromEpochMs, utteranceFrom } from './mapping.ts';

describe('mapping the processes to the port', () => {
  it('epoch milliseconds become an ISO instant', () => {
    expect(isoFromEpochMs(0)).toBe('1970-01-01T00:00:00.000Z');
  });

  it('the microphone holder is the lowest pid, named by bundle id, then executable, then pid', () => {
    expect(holderOf([])).toBeNull();
    expect(
      holderOf([
        { pid: 9, bundleId: 'com.b', executable: null },
        { pid: 3, bundleId: 'com.a', executable: null },
      ]),
    ).toBe('com.a');
    expect(holderOf([{ pid: 3, bundleId: null, executable: '/usr/bin/sox' }])).toBe('sox');
    expect(holderOf([{ pid: 3, bundleId: null, executable: null }])).toBe('pid 3');
  });

  it('an utterance keeps its id and text and says whether it overlapped the assistant', () => {
    expect(
      utteranceFrom({ id: 'u', text: 'oi', audioEndAt: 0, overlappedOwnSpeech: false }),
    ).toEqual({
      id: 'u',
      text: 'oi',
      capturedAt: '1970-01-01T00:00:00.000Z',
      source: 'microphone',
      overlapsAssistantSpeech: false,
    });
  });
});
