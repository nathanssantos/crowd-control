import {
  type AccountAvailability,
  availabilityOf,
  LIMIT_REACHED,
  SESSION_LIMIT,
  type UsageLimit,
} from '@crowd-control/core';
import type { Account } from '@crowd-control/protocol';
import { formatClock, formatWeekday } from '../../lib/format.ts';
import { messages } from '../../messages.ts';

const words = messages.accounts;
const WEEK_LIMIT = 'seven_day';
const MODEL_LIMIT_PREFIX = 'model:';
const WHOLE = 100;

export function accountLabel(account: Pick<Account, 'label'> | undefined): string {
  if (account === undefined) return words.removedAccount;
  return account.label === '' ? words.machineAccount : account.label;
}

export function identityLine(account: Pick<Account, 'identity'>): string {
  const { identity } = account;
  if (identity === null) return words.nobodySignedIn;
  const parts = [identity.plan, identity.organization, identity.email].filter(
    (part) => part !== null && part !== '',
  );
  return parts.length === 0 ? words.nobodySignedIn : parts.join(' · ');
}

export type AvailabilityWord = AccountAvailability['state'] | 'unread';

export function availabilityWord(
  limits: UsageLimit[],
  now: number,
  sessionThreshold: number,
): AvailabilityWord {
  if (limits.length === 0) return 'unread';
  return availabilityOf(limits, new Date(now), { sessionThreshold }).state;
}

function partOfTheWeek(limitType: string): string | null {
  if (limitType.startsWith(MODEL_LIMIT_PREFIX)) return limitType.slice(MODEL_LIMIT_PREFIX.length);
  if (!limitType.startsWith(WEEK_LIMIT)) return null;
  return limitType.slice(WEEK_LIMIT.length).replace(/^_/u, '');
}

function windowName(limit: UsageLimit): string {
  if (limit.limitType === SESSION_LIMIT) return words.sessionWindow;
  const part = partOfTheWeek(limit.limitType);
  const base = part === null ? words.otherWindow : words.weekWindow;
  const detail = limit.label ?? part ?? '';
  return detail === '' ? base : `${base} (${detail})`;
}

function backAt(limit: UsageLimit): string | null {
  if (limit.resetsAt === null) return null;
  const clock = formatClock(limit.resetsAt);
  if (clock === null) return null;
  const day = limit.limitType === SESSION_LIMIT ? null : formatWeekday(limit.resetsAt);
  return words.backAt(day === null ? words.atClock(clock) : words.atDayAndClock(day, clock));
}

export function saysSomething(limit: UsageLimit): boolean {
  return (
    limit.usingOverage ||
    limit.status === LIMIT_REACHED ||
    limit.utilization !== null ||
    limit.resetsAt !== null
  );
}

export function limitSentence(limit: UsageLimit): string {
  const back = backAt(limit);
  if (limit.usingOverage) return words.usingOverage;
  if (limit.status === LIMIT_REACHED) {
    return [words.limitReached, back].filter((part) => part !== null).join(' · ');
  }
  const used =
    limit.utilization === null ? null : words.used(Math.round(limit.utilization * WHOLE));
  const reading = [used, back].filter((part) => part !== null).join(' · ');
  return reading === '' ? windowName(limit) : `${windowName(limit)}: ${reading}`;
}
