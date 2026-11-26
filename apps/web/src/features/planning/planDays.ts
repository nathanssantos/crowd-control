import { previousWorkingDay } from '@crowd-control/core';
import { messages } from '../../messages.ts';

const LOCALE = 'pt-BR';
const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;
const DAY_MS = 1000 * 60 * 60 * 24; // 24 h
export const PLAN_HORIZON_DAYS = 5;

const weekday = new Intl.DateTimeFormat(LOCALE, { weekday: 'long', timeZone: 'UTC' });
const shortDate = new Intl.DateTimeFormat(LOCALE, {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function localDay(time: number): string {
  const date = new Date(time);
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function utcOf(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

function nextCalendarDay(day: string): string {
  return new Date(utcOf(day).getTime() + DAY_MS).toISOString().slice(0, 10);
}

export function dayLabel(day: string, today: string): string {
  const date = utcOf(day);
  const name =
    day === today
      ? messages.planning.today
      : day === nextCalendarDay(today)
        ? messages.planning.tomorrow
        : weekday.format(date);
  return messages.planning.day(name, shortDate.format(date));
}

export function summarySince(now: number): string {
  const [year, month, day] = previousWorkingDay(localDay(now)).split('-').map(Number);
  return new Date(year ?? 0, (month ?? 1) - 1, day ?? 1).toISOString();
}

export function minutesAsDuration(minutes: number): number {
  return minutes * MS_PER_MINUTE;
}

export function minutesAsHours(minutes: number): number {
  return Math.round((minutes / MINUTES_PER_HOUR) * 100) / 100;
}

export function hoursOf(text: string): number | null | 'invalid' {
  const trimmed = text.trim().replace(',', '.');
  if (trimmed === '') return null;
  const hours = Number(trimmed);
  return Number.isFinite(hours) && hours > 0 ? hours : 'invalid';
}

export function hoursAsMinutes(text: string): number | null | 'invalid' {
  const hours = hoursOf(text);
  return typeof hours === 'number' ? Math.max(1, Math.round(hours * MINUTES_PER_HOUR)) : hours;
}

export function movedWithin(keys: string[], key: string, step: -1 | 1): string[] {
  const from = keys.indexOf(key);
  const to = from + step;
  if (from === -1 || to < 0 || to >= keys.length) return keys;
  const reordered = [...keys];
  const [moving] = reordered.splice(from, 1);
  if (moving !== undefined) reordered.splice(to, 0, moving);
  return reordered;
}
