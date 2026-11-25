const LOCALE = 'pt-BR';
const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;

const costFormat = new Intl.NumberFormat(LOCALE, {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const compactFormat = new Intl.NumberFormat(LOCALE, {
  notation: 'compact',
  maximumFractionDigits: 1,
});
const integerFormat = new Intl.NumberFormat(LOCALE);
const clockFormat = new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', minute: '2-digit' });

const hoursFormat = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 2 });

export function formatHours(hours: number): string {
  return hoursFormat.format(hours);
}

export function formatCost(costUsd: number): string {
  return costFormat.format(costUsd);
}

export function formatTokens(tokens: number): string {
  return compactFormat.format(tokens);
}

export function formatCount(count: number): string {
  return integerFormat.format(count);
}

export function formatDuration(durationMs: number): string {
  if (durationMs >= 0 && durationMs < MS_PER_SECOND) return `${Math.round(durationMs)} ms`;
  const totalSeconds = Math.max(0, Math.round(durationMs / MS_PER_SECOND));
  const seconds = totalSeconds % SECONDS_PER_MINUTE;
  const totalMinutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE);
  const minutes = totalMinutes % MINUTES_PER_HOUR;
  const hours = Math.floor(totalMinutes / MINUTES_PER_HOUR);
  if (hours > 0) return `${hours} h ${minutes} min`;
  if (minutes > 0) return `${minutes} min ${seconds} s`;
  return `${seconds} s`;
}

export function formatRoughDuration(durationMs: number): string {
  const totalSeconds = Math.max(0, Math.round(durationMs / MS_PER_SECOND));
  if (totalSeconds < SECONDS_PER_MINUTE) return `${totalSeconds} s`;
  const totalMinutes = Math.round(totalSeconds / SECONDS_PER_MINUTE);
  const minutes = totalMinutes % MINUTES_PER_HOUR;
  const hours = Math.floor(totalMinutes / MINUTES_PER_HOUR);
  if (hours === 0) return `${minutes} min`;
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
}

const weekdayFormat = new Intl.DateTimeFormat(LOCALE, { weekday: 'short' });

export function formatWeekday(isoTime: string): string | null {
  const time = new Date(isoTime);
  return Number.isNaN(time.getTime()) ? null : weekdayFormat.format(time);
}

export function formatClock(isoTime: string): string | null {
  const time = new Date(isoTime);
  return Number.isNaN(time.getTime()) ? null : clockFormat.format(time);
}

const MS_PER_MINUTE = MS_PER_SECOND * SECONDS_PER_MINUTE;
const MS_PER_HOUR = MS_PER_MINUTE * MINUTES_PER_HOUR;
const HOURS_PER_DAY = 24;
const MS_PER_DAY = MS_PER_HOUR * HOURS_PER_DAY;
const DAYS_PER_MONTH = 30;
const DAYS_PER_YEAR = 365;
const BYTES_PER_KILOBYTE = 1000;

const relativeFormat = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' });
const fullDateFormat = new Intl.DateTimeFormat(LOCALE, { dateStyle: 'long', timeStyle: 'short' });
const BYTE_UNITS = ['B', 'kB', 'MB', 'GB'] as const;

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

export function formatFullDate(isoTime: string): string | null {
  const time = new Date(isoTime);
  return Number.isNaN(time.getTime()) ? null : fullDateFormat.format(time);
}

export function formatBytes(bytes: number): string {
  let amount = Math.max(0, bytes);
  let unit = 0;
  while (amount >= BYTES_PER_KILOBYTE && unit < BYTE_UNITS.length - 1) {
    amount /= BYTES_PER_KILOBYTE;
    unit += 1;
  }
  const digits = unit === 0 || amount >= 10 ? 0 : 1;
  const formatted = amount.toLocaleString(LOCALE, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${formatted} ${BYTE_UNITS[unit] ?? 'B'}`;
}
