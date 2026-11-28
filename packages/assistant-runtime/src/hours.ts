import type { ListeningHours } from '@crowd-control/protocol';

const MINUTES_IN_HOUR = 60;
const DAYS_IN_WEEK = 7;

function minutesOf(clockTime: string): number {
  const [hours = 0, minutes = 0] = clockTime.split(':').map(Number);
  return hours * MINUTES_IN_HOUR + minutes;
}

export function withinListeningHours(hours: ListeningHours, now: Date): boolean {
  if (!hours.enabled) return true;
  const day = now.getDay();
  const minute = now.getHours() * MINUTES_IN_HOUR + now.getMinutes();
  const start = minutesOf(hours.start);
  const end = minutesOf(hours.end);
  if (start <= end) return hours.days.includes(day) && minute >= start && minute < end;
  const yesterday = (day + DAYS_IN_WEEK - 1) % DAYS_IN_WEEK;
  return (
    (minute >= start && hours.days.includes(day)) ||
    (minute < end && hours.days.includes(yesterday))
  );
}
