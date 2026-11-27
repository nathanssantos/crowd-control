import { describe, expect, it } from 'vitest';
import { formatClock, formatRelativeTime, formatWeekday } from './format.ts';

const NOW = Date.parse('2026-11-25T12:00:00.000Z');

function ago(milliseconds: number): string {
  return new Date(NOW - milliseconds).toISOString();
}

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('time and size written for a person', () => {
  it.each([
    [5 * MINUTE, 'há 5 minutos'],
    [2 * HOUR, 'há 2 horas'],
    [26 * HOUR, 'ontem'],
    [8 * DAY, 'há 8 dias'],
    [70 * DAY, 'há 2 meses'],
    [800 * DAY, 'há 2 anos'],
  ])('a change %i ms ago reads as %s', (elapsed, expected) => {
    expect(formatRelativeTime(ago(elapsed), NOW)).toBe(expected);
  });

  it('a time that is not a date has no relative form, clock nor weekday', () => {
    expect(formatRelativeTime('not a date', NOW)).toBeNull();
    expect(formatClock('not a date')).toBeNull();
    expect(formatWeekday('not a date')).toBeNull();
  });
});
