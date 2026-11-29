import {
  type Account,
  type AccountLeaveReason,
  DEFAULT_ACCOUNT_SWITCHING,
  type TerminalSession,
} from '@crowd-control/protocol';
import {
  accountsInOrder,
  LIMIT_REACHED,
  limitEndsAt,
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

export interface LimitCheck {
  now: Date;
  policy: SwitchPolicy;
}

export function availabilityOf(
  limits: UsageLimit[],
  { now, policy }: LimitCheck,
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

export interface AccountPickOptions extends LimitCheck {
  limitsByAccount: Record<string, UsageLimit[] | undefined>;
}

export function pickAccount(
  accountsInOrder: AccountChoice[],
  { limitsByAccount, now, policy }: AccountPickOptions,
): AccountPick {
  const candidates = accountsInOrder
    .filter((account) => account.enabled)
    .map((account) => ({
      accountId: account.id,
      availability: availabilityOf(limitsByAccount[account.id] ?? [], { now, policy }),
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
  state: Pick<WorkspaceState, 'accounts' | 'accountOrder' | 'limits' | 'settings'>,
  now: Date,
): Account | null {
  const switching = state.settings.accountSwitching ?? DEFAULT_ACCOUNT_SWITCHING;
  const accounts = accountsInOrder(state);
  const limitsByAccount = Object.fromEntries(
    accounts.map((account) => [account.id, Object.values(state.limits[account.id] ?? {})]),
  );
  const pick = pickAccount(accounts, {
    limitsByAccount,
    now,
    policy: { sessionThreshold: switching.sessionThreshold },
  });
  return pick ? (state.accounts[pick.accountId] ?? null) : null;
}

export function pickAccountFor(
  state: Pick<WorkspaceState, 'accounts' | 'accountOrder' | 'limits' | 'settings'>,
  { projectId, now }: { projectId: string; now: Date },
): AccountPick {
  const switching = state.settings.accountSwitching ?? DEFAULT_ACCOUNT_SWITCHING;
  const allowed = accountsInOrder(state).filter(
    (account) =>
      account.allowedProjectIds === null || account.allowedProjectIds.includes(projectId),
  );
  const limitsByAccount = Object.fromEntries(
    allowed.map((account) => [account.id, Object.values(state.limits[account.id] ?? {})]),
  );
  return pickAccount(allowed, {
    limitsByAccount,
    now,
    policy: { sessionThreshold: switching.sessionThreshold },
  });
}

const WEEKLY_LIMIT_PREFIX = 'seven_day';
const AT_THE_LIMIT: ReadonlySet<AccountLeaveReason> = new Set([
  'weekly_limit',
  'usage_credits',
  'limit_reached',
]);

export type AccountLeaveWhen = 'turn_end' | 'now';

export interface AccountMove {
  fromAccountId: string;
  toAccountId: string;
  reason: AccountLeaveReason;
  when: AccountLeaveWhen;
}

export interface EveryAccountAtLimit {
  projectIds: (string | null)[];
  firstBackAt: string | null;
}

type AccountState = Pick<WorkspaceState, 'accounts' | 'accountOrder' | 'limits' | 'settings'>;

function policyOf(settings: WorkspaceState['settings']): SwitchPolicy {
  const switching = settings.accountSwitching ?? DEFAULT_ACCOUNT_SWITCHING;
  return { sessionThreshold: switching.sessionThreshold };
}

function limitsOf(state: Pick<WorkspaceState, 'limits'>, accountId: string): UsageLimit[] {
  return Object.values(state.limits[accountId] ?? {});
}

function mayWorkOn(account: Account, projectId: string | null): boolean {
  if (account.allowedProjectIds === null) return true;
  return projectId !== null && account.allowedProjectIds.includes(projectId);
}

function isNearTheSessionLimit(limit: UsageLimit, policy: SwitchPolicy): boolean {
  return (
    limit.limitType === SESSION_LIMIT &&
    (limit.status === NEAR_LIMIT_STATUS || (limit.utilization ?? 0) >= policy.sessionThreshold)
  );
}

function blockingLimits(limits: UsageLimit[], { now, policy }: LimitCheck): UsageLimit[] {
  return limits.filter(
    (limit) =>
      limitStillCounts(limit, now) &&
      (limit.usingOverage ||
        limit.status === LIMIT_REACHED ||
        isNearTheSessionLimit(limit, policy)),
  );
}

export function leaveReasonOf(limits: UsageLimit[], check: LimitCheck): AccountLeaveReason | null {
  const blocking = blockingLimits(limits, check);
  if (blocking.some((limit) => limit.usingOverage)) return 'usage_credits';
  const reached = blocking.filter((limit) => limit.status === LIMIT_REACHED);
  if (reached.some((limit) => limit.limitType.startsWith(WEEKLY_LIMIT_PREFIX))) {
    return 'weekly_limit';
  }
  if (reached.length > 0) return 'limit_reached';
  return blocking.length > 0 ? 'session_near_limit' : null;
}

export function isSignedIn(account: Pick<Account, 'identity'>): boolean {
  return account.identity !== null;
}

function hasRoom(state: AccountState, { account, now }: { account: Account; now: Date }): boolean {
  return (
    isSignedIn(account) &&
    leaveReasonOf(limitsOf(state, account.id), { now, policy: policyOf(state.settings) }) === null
  );
}

export function accountForProject(
  state: AccountState,
  { projectId, now }: { projectId: string | null; now: Date },
): Account | null {
  return (
    accountsInOrder(state).find(
      (account) =>
        account.enabled && mayWorkOn(account, projectId) && hasRoom(state, { account, now }),
    ) ?? null
  );
}

function whenToLeave(
  session: Pick<TerminalSession, 'state' | 'agents'>,
  reason: AccountLeaveReason,
): AccountLeaveWhen {
  if (session.state === 'failed') return AT_THE_LIMIT.has(reason) ? 'now' : 'turn_end';
  return session.state === 'idle' && session.agents.length === 0 ? 'now' : 'turn_end';
}

export function accountMoveFor(
  state: AccountState,
  {
    session,
    now,
  }: { session: Pick<TerminalSession, 'projectId' | 'state' | 'agents' | 'accountId'>; now: Date },
): AccountMove | null {
  const switching = state.settings.accountSwitching ?? DEFAULT_ACCOUNT_SWITCHING;
  if (!switching.automatic) return null;
  const current = session.accountId ? state.accounts[session.accountId] : undefined;
  if (!current) return null;
  const reason = leaveReasonOf(limitsOf(state, current.id), {
    now,
    policy: policyOf(state.settings),
  });
  if (reason === null) return null;
  const projectId = session.projectId ?? null;
  const next = accountsInOrder(state).find(
    (account) =>
      account.id !== current.id &&
      account.enabled &&
      mayWorkOn(account, projectId) &&
      hasRoom(state, { account, now }),
  );
  if (!next) return null;
  return {
    fromAccountId: current.id,
    toAccountId: next.id,
    reason,
    when: whenToLeave(session, reason),
  };
}

function backAt(state: AccountState, { account, now }: { account: Account; now: Date }): number {
  const blocking = blockingLimits(limitsOf(state, account.id), {
    now,
    policy: policyOf(state.settings),
  });
  return Math.max(...blocking.map(limitEndsAt));
}

export function everyAccountAtLimit(
  state: AccountState & Pick<WorkspaceState, 'terminals'>,
  now: Date,
): EveryAccountAtLimit | null {
  const projectIds = [
    ...new Set(Object.values(state.terminals).map((terminal) => terminal.projectId ?? null)),
  ];
  const usableFor = (projectId: string | null) =>
    accountsInOrder(state).filter(
      (account) => account.enabled && isSignedIn(account) && mayWorkOn(account, projectId),
    );
  const blocked = projectIds.filter(
    (projectId) => usableFor(projectId).length > 0 && !accountForProject(state, { projectId, now }),
  );
  if (blocked.length === 0) return null;
  const waitedFor = [...new Set(blocked.flatMap(usableFor))];
  const soonest = Math.min(...waitedFor.map((account) => backAt(state, { account, now })));
  return {
    projectIds: blocked,
    firstBackAt: Number.isFinite(soonest) ? new Date(soonest).toISOString() : null,
  };
}
