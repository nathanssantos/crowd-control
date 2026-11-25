import { type Account, DEFAULT_ACCOUNT_SWITCHING } from '@crowd-control/protocol';
import {
  accountsInOrder,
  LIMIT_REACHED,
  limitStillCounts,
  type UsageLimit,
  type WorkspaceState,
} from './workspace.ts';

export const SESSION_LIMIT = 'five_hour';
export const NEAR_LIMIT_STATUS = 'allowed_warning';

export interface AccountChoice {
  id: string;
  enabled: boolean;
}

export interface SwitchPolicy {
  sessionThreshold: number;
}

export type AccountAvailability =
  | { state: 'available' }
  | { state: 'near_limit'; limitType: string; resetsAt: string | null }
  | { state: 'exhausted'; limitType: string; resetsAt: string | null };

export type AccountPick = {
  accountId: string;
  availability: AccountAvailability;
  everyAccountExhausted: boolean;
} | null;

export function availabilityOf(
  limits: UsageLimit[],
  now: Date,
  policy: SwitchPolicy,
): AccountAvailability {
  const inEffect = limits.filter((limit) => limitStillCounts(limit, now));
  const reached = latestReset(
    inEffect.filter((limit) => limit.status === LIMIT_REACHED || limit.usingOverage),
  );
  if (reached) {
    return { state: 'exhausted', limitType: reached.limitType, resetsAt: reached.resetsAt };
  }
  const near = inEffect.find(
    (limit) =>
      limit.limitType === SESSION_LIMIT &&
      (limit.status === NEAR_LIMIT_STATUS || (limit.utilization ?? 0) >= policy.sessionThreshold),
  );
  if (near) return { state: 'near_limit', limitType: near.limitType, resetsAt: near.resetsAt };
  return { state: 'available' };
}

function latestReset(limits: UsageLimit[]): UsageLimit | null {
  return limits.reduce<UsageLimit | null>((latest, limit) => {
    if (!latest) return limit;
    if (latest.resetsAt === null) return latest;
    if (limit.resetsAt === null) return limit;
    return Date.parse(limit.resetsAt) > Date.parse(latest.resetsAt) ? limit : latest;
  }, null);
}

export function pickAccount(
  accountsInOrder: AccountChoice[],
  limitsByAccount: Record<string, UsageLimit[] | undefined>,
  now: Date,
  policy: SwitchPolicy,
): AccountPick {
  const candidates = accountsInOrder
    .filter((account) => account.enabled)
    .map((account) => ({
      accountId: account.id,
      availability: availabilityOf(limitsByAccount[account.id] ?? [], now, policy),
    }));
  const pick =
    candidates.find((candidate) => candidate.availability.state === 'available') ??
    candidates.find((candidate) => candidate.availability.state === 'near_limit');
  if (pick) return { ...pick, everyAccountExhausted: false };
  const firstBack = candidates.reduce<(typeof candidates)[number] | null>((soonest, candidate) => {
    if (!soonest) return candidate;
    return resetTime(candidate.availability) < resetTime(soonest.availability)
      ? candidate
      : soonest;
  }, null);
  return firstBack ? { ...firstBack, everyAccountExhausted: true } : null;
}

function resetTime(availability: AccountAvailability): number {
  if (availability.state === 'available') return 0;
  return availability.resetsAt === null
    ? Number.POSITIVE_INFINITY
    : Date.parse(availability.resetsAt);
}

export function accountInUse(
  state: Pick<WorkspaceState, 'accounts' | 'accountOrder' | 'limits' | 'settings' | 'sessions'>,
  now: Date,
): Account | null {
  const working = Object.values(state.sessions)
    .filter((session) => session.state === 'working' || session.state === 'waiting')
    .sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt))
    .flatMap((session) => (session.accountId ? [state.accounts[session.accountId]] : []))
    .find((account) => account !== undefined);
  if (working) return working;
  const switching = state.settings.accountSwitching ?? DEFAULT_ACCOUNT_SWITCHING;
  const accounts = accountsInOrder(state);
  const limitsByAccount = Object.fromEntries(
    accounts.map((account) => [account.id, Object.values(state.limits[account.id] ?? {})]),
  );
  const pick = pickAccount(accounts, limitsByAccount, now, {
    sessionThreshold: switching.sessionThreshold,
  });
  return pick ? (state.accounts[pick.accountId] ?? null) : null;
}

export function pickAccountFor(
  state: Pick<WorkspaceState, 'accounts' | 'accountOrder' | 'limits' | 'settings'>,
  projectId: string,
  now: Date,
): AccountPick {
  const switching = state.settings.accountSwitching ?? DEFAULT_ACCOUNT_SWITCHING;
  const allowed = accountsInOrder(state).filter(
    (account) =>
      account.allowedProjectIds === null || account.allowedProjectIds.includes(projectId),
  );
  const limitsByAccount = Object.fromEntries(
    allowed.map((account) => [account.id, Object.values(state.limits[account.id] ?? {})]),
  );
  return pickAccount(allowed, limitsByAccount, now, {
    sessionThreshold: switching.sessionThreshold,
  });
}
