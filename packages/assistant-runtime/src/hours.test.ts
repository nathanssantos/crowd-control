import type { ListeningHours } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { withinListeningHours } from './hours.ts';

const WORKDAYS: ListeningHours = {
  enabled: true,
  start: '08:00',
  end: '19:00',
  days: [1, 2, 3, 4, 5],
};
const MONDAY_AT = (time: string) => new Date(`2026-11-30T${time}:00`);

describe('the hours of listening', () => {
  it('with the rule off, every hour counts', () => {
    expect(withinListeningHours({ ...WORKDAYS, enabled: false }, MONDAY_AT('23:00'))).toBe(true);
  });

  it.each([
    ['07:59', false],
    ['08:00', true],
    ['18:59', true],
    ['19:00', false],
  ])('on a workday at %s: %s', (time, within) => {
    expect(withinListeningHours(WORKDAYS, MONDAY_AT(time))).toBe(within);
  });

  it('a day outside the list does not count', () => {
    expect(withinListeningHours(WORKDAYS, new Date('2026-11-29T10:00:00'))).toBe(false);
  });

  it('an interval through midnight belongs to the day it started', () => {
    const night: ListeningHours = { enabled: true, start: '22:00', end: '02:00', days: [1] };
    expect(withinListeningHours(night, MONDAY_AT('23:00'))).toBe(true);
    expect(withinListeningHours(night, new Date('2026-12-01T01:00:00'))).toBe(true);
    expect(withinListeningHours(night, new Date('2026-12-01T03:00:00'))).toBe(false);
    expect(withinListeningHours(night, MONDAY_AT('01:00'))).toBe(false);
  });
});
