import { describe, expect, it } from 'vitest';
import { type Ratchets, ratchetVerdict, recordedLower } from './ratchet.ts';

const RATCHETS: Ratchets = {
  'swift-warnings': { count: 10, accepts: 'old warnings', why: 'migration pending' },
};

describe('count ratchet', () => {
  it('holds when the count is the recorded one', () => {
    expect(ratchetVerdict(RATCHETS, { name: 'swift-warnings', count: 10 })).toEqual([]);
  });

  it('fails when the count grows', () => {
    expect(ratchetVerdict(RATCHETS, { name: 'swift-warnings', count: 11 })).toEqual([
      'swift-warnings grew from 10 to 11: fix the new findings.',
    ]);
  });

  it('fails when the count drops until the lower number is recorded, so it never creeps back', () => {
    expect(ratchetVerdict(RATCHETS, { name: 'swift-warnings', count: 7 })).toEqual([
      'swift-warnings dropped from 10 to 7: record it with pnpm quality:record swift-warnings 7.',
    ]);
  });

  it('fails for a measurement nobody recorded', () => {
    expect(ratchetVerdict(RATCHETS, { name: 'python-types', count: 0 })).toEqual([
      'python-types has no recorded ratchet.',
    ]);
  });

  it('records a lower count and keeps what it accepts and why', () => {
    expect(recordedLower(RATCHETS, { name: 'swift-warnings', count: 4 })).toEqual({
      'swift-warnings': { count: 4, accepts: 'old warnings', why: 'migration pending' },
    });
  });

  it('refuses to record a higher count', () => {
    expect(() => recordedLower(RATCHETS, { name: 'swift-warnings', count: 12 })).toThrow(
      'swift-warnings only goes down: 12 is above the recorded 10.',
    );
  });

  it('refuses to record a ratchet that does not exist', () => {
    expect(() => recordedLower(RATCHETS, { name: 'python-types', count: 0 })).toThrow(
      'python-types has no recorded ratchet.',
    );
  });
});
