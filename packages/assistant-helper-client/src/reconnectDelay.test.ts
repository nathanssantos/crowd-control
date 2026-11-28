import { describe, expect, it } from 'vitest';
import { reconnectDelay } from './client.ts';

describe('the reconnect delay', () => {
  it('doubles from the first delay and stops growing at five seconds', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 20].map((attempt) => reconnectDelay(250, attempt))).toEqual([
      250, 500, 1000, 2000, 4000, 5000, 5000, 5000,
    ]);
  });
});
