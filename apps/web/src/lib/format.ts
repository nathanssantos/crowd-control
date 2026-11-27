const LOCALE = 'pt-BR';
const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
const MS_PER_MINUTE = MS_PER_SECOND * SECONDS_PER_MINUTE;
const MS_PER_HOUR = MS_PER_MINUTE * MINUTES_PER_HOUR;
const HOURS_PER_DAY = 24;
const MS_PER_DAY = MS_PER_HOUR * HOURS_PER_DAY;
const DAYS_PER_MONTH = 30;
const DAYS_PER_YEAR = 365;

const clockFormat = new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', minute: '2-digit' });
const weekdayFormat = new Intl.DateTimeFormat(LOCALE, { weekday: 'short' });
const relativeFormat = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' });

export function formatWeekday(isoTime: string): string | null {
  const time = new Date(isoTime);
  return Number.isNaN(time.getTime()) ? null : weekdayFormat.format(time);
}

export function formatClock(isoTime: string): string | null {
  const time = new Date(isoTime);
  return Number.isNaN(time.getTime()) ? null : clockFormat.format(time);
}

export function formatRelativeTime(isoTime: string, now: number): string | null {
  const time = Date.parse(isoTime);
  if (Number.isNaN(time)) return null;
  const elapsed = time - now;
  const days = Math.round(elapsed / MS_PER_DAY);
  if (Math.abs(days) >= DAYS_PER_YEAR) {
    return relativeFormat.format(Math.round(days / DAYS_PER_YEAR), 'year');
  }
  if (Math.abs(days) >= DAYS_PER_MONTH) {
    return relativeFormat.format(Math.round(days / DAYS_PER_MONTH), 'month');
  }
  if (Math.abs(elapsed) >= MS_PER_DAY) return relativeFormat.format(days, 'day');
  if (Math.abs(elapsed) >= MS_PER_HOUR) {
    return relativeFormat.format(Math.round(elapsed / MS_PER_HOUR), 'hour');
  }
  return relativeFormat.format(Math.round(elapsed / MS_PER_MINUTE), 'minute');
}
