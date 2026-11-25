import type {
  EventEnvelope,
  PlannableItem,
  PlanState,
  StatusCategory,
  TypicalWork,
} from '@crowd-control/protocol';

const MINUTE_MS = 1000 * 60; // 1 min
const QUARTER_HOUR_MINUTES = 15;
const DAY_MS = 1000 * 60 * 60 * 24; // 24 h
const SATURDAY = 6;
const SUNDAY = 0;

const CATEGORY_ORDER: Record<StatusCategory, number> = {
  in_progress: 0,
  todo: 1,
  in_review: 2,
  done: 3,
};

export function emptyPlan(): PlanState {
  return { days: {}, estimates: {} };
}

export function applyToPlan(plan: PlanState, event: EventEnvelope): PlanState {
  switch (event.type) {
    case 'plan.day_ordered': {
      const { day, itemKeys } = event.payload;
      const moving = new Set(itemKeys);
      const days: Record<string, string[]> = {};
      for (const [planned, keys] of Object.entries(plan.days)) {
        if (planned === day) continue;
        const kept = keys.filter((key) => !moving.has(key));
        if (kept.length > 0) days[planned] = kept;
      }
      if (day !== null && moving.size > 0) days[day] = [...moving];
      return { ...plan, days };
    }
    case 'plan.estimated': {
      const { itemKey, minutes } = event.payload;
      const { [itemKey]: _previous, ...estimates } = plan.estimates;
      return {
        ...plan,
        estimates: minutes === null ? estimates : { ...estimates, [itemKey]: minutes },
      };
    }
    default:
      return plan;
  }
}

function dateOf(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

function dayOf(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function upcomingDays(today: string, count: number): string[] {
  const days = [today];
  let cursor = dateOf(today);
  while (days.length < count) {
    cursor = new Date(cursor.getTime() + DAY_MS);
    const weekday = cursor.getUTCDay();
    if (weekday !== SATURDAY && weekday !== SUNDAY) days.push(dayOf(cursor));
  }
  return days;
}

export function previousWorkingDay(today: string): string {
  let cursor = new Date(dateOf(today).getTime() - DAY_MS);
  while (cursor.getUTCDay() === SATURDAY || cursor.getUTCDay() === SUNDAY) {
    cursor = new Date(cursor.getTime() - DAY_MS);
  }
  return dayOf(cursor);
}

export interface WorkedTurn {
  at: string;
  durationMs: number;
}

export function workedMinutes(turns: WorkedTurn[], since: string | null = null): number {
  const counted = turns.filter((turn) => since === null || turn.at > since);
  const total = counted.reduce((sum, turn) => sum + Math.max(turn.durationMs, 0), 0);
  return Math.round(total / MINUTE_MS);
}

export function typicalWork(minutes: number[]): TypicalWork | null {
  const measured = minutes.filter((value) => value > 0).sort((a, b) => a - b);
  if (measured.length === 0) return null;
  const middle = Math.floor(measured.length / 2);
  const upper = measured[middle] ?? 0;
  const median =
    measured.length % 2 === 1 ? upper : Math.round(((measured[middle - 1] ?? upper) + upper) / 2);
  return { minutes: median, measuredItems: measured.length };
}

export function hoursToSuggest(minutes: number): number {
  if (minutes <= 0) return 0;
  return (Math.ceil(minutes / QUARTER_HOUR_MINUTES) * QUARTER_HOUR_MINUTES) / 60;
}

export type EstimateSource = 'person' | 'measured';

export interface PlanEstimate {
  minutes: number;
  from: EstimateSource;
}

export interface PlanEntry {
  key: string;
  item: PlannableItem | null;
  plannedFor: string | null;
  estimate: PlanEstimate | null;
  workedMinutes: number;
  remainingMinutes: number | null;
}

export interface PlanDay {
  day: string;
  entries: PlanEntry[];
  remainingMinutes: number;
  unestimated: number;
}

export interface PlanLayout {
  overdue: PlanEntry[];
  days: PlanDay[];
  later: PlanEntry[];
  unplanned: PlanEntry[];
}

export interface PlanLayoutInput {
  plan: PlanState;
  items: PlannableItem[];
  typical: Record<string, TypicalWork | null>;
  today: string;
  horizon: number;
}

export function estimateOf(
  key: string,
  item: PlannableItem | null,
  plan: PlanState,
  typical: Record<string, TypicalWork | null>,
): PlanEstimate | null {
  const given = plan.estimates[key];
  if (given !== undefined) return { minutes: given, from: 'person' };
  const measured = item?.kind === 'task' ? typical[item.projectId] : null;
  return measured ? { minutes: measured.minutes, from: 'measured' } : null;
}

function entryOf(
  key: string,
  plannedFor: string | null,
  byKey: Map<string, PlannableItem>,
  input: PlanLayoutInput,
): PlanEntry {
  const item = byKey.get(key) ?? null;
  const estimate = estimateOf(key, item, input.plan, input.typical);
  const worked = item?.workedMinutes ?? 0;
  return {
    key,
    item,
    plannedFor,
    estimate,
    workedMinutes: worked,
    remainingMinutes: estimate ? Math.max(estimate.minutes - worked, 0) : null,
  };
}

function isFinished(entry: PlanEntry): boolean {
  return entry.item?.status.category === 'done';
}

export function planLayout(input: PlanLayoutInput): PlanLayout {
  const byKey = new Map(input.items.map((item) => [item.key, item]));
  const visible = upcomingDays(input.today, input.horizon);
  const last = visible.at(-1) ?? input.today;
  const planned = new Set(Object.values(input.plan.days).flat());
  const plannedDays = Object.keys(input.plan.days).sort();
  const entriesOf = (day: string) =>
    (input.plan.days[day] ?? []).map((key) => entryOf(key, day, byKey, input));

  const overdue = plannedDays
    .filter((day) => day < input.today)
    .flatMap(entriesOf)
    .filter((entry) => !isFinished(entry));
  const later = plannedDays.filter((day) => day > last).flatMap(entriesOf);
  const days = visible.map((day) => {
    const entries = entriesOf(day);
    return {
      day,
      entries,
      remainingMinutes: entries.reduce((sum, entry) => sum + (entry.remainingMinutes ?? 0), 0),
      unestimated: entries.filter((entry) => entry.estimate === null).length,
    };
  });
  const unplanned = input.items
    .filter((item) => !planned.has(item.key) && item.status.category !== 'done')
    .sort((a, b) => CATEGORY_ORDER[a.status.category] - CATEGORY_ORDER[b.status.category])
    .map((item) => entryOf(item.key, null, byKey, input));
  return { overdue, days, later, unplanned };
}
