import { describe, expect, it } from 'vitest';
import { commandTimeout, reconnectDelay } from './client.ts';

describe('the command timeout', () => {
  it('gives the audio engine commands twenty seconds, and the others the default', () => {
    expect(commandTimeout('capture.start', 5000)).toBe(20_000);
    expect(commandTimeout('capture.stop', 5000)).toBe(20_000);
    expect(commandTimeout('capture.setVoiceProcessing', 30_000)).toBe(30_000);
    expect(commandTimeout('play.stop', 5000)).toBe(5000);
  });
});

describe('the reconnect delay', () => {
  it('doubles from the first delay and stops growing at five seconds', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 20].map((attempt) => reconnectDelay(250, attempt))).toEqual([
      250, 500, 1000, 2000, 4000, 5000, 5000, 5000,
    ]);
  });
});
