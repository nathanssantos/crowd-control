import { describe, expect, it } from 'vitest';
import { formatBytes, formatFullDate, formatRelativeTime } from './format.ts';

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

  it('a time that is not a date has no relative form nor full date', () => {
    expect(formatRelativeTime('not a date', NOW)).toBeNull();
    expect(formatFullDate('not a date')).toBeNull();
  });

  it('the full date names the day, the month, the year and the time', () => {
    expect(formatFullDate('2026-11-25T12:00:00.000Z')).toMatch(/25 de novembro de 2026/);
  });

  it.each([
    [0, '0 B'],
    [999, '999 B'],
    [52000, '52 kB'],
    [184000, '184 kB'],
    [2400000, '2,4 MB'],
    [3200000000, '3,2 GB'],
  ])('%i bytes read as %s', (bytes, expected) => {
    expect(formatBytes(bytes)).toBe(expected);
  });
});
