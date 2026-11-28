import {
  type Account,
  type AssistantView,
  DEFAULT_ACCOUNT,
  DEFAULT_ACCOUNT_ID,
  DEFAULT_WORKSPACE_SETTINGS,
  type EventEnvelope,
  type Pending,
  type Project,
  type TerminalSession,
  type WorkspaceSettings,
} from '@crowd-control/protocol';
import { applyToAssistant, assistantViewOf, emptyAssistantView } from './assistant.ts';

export interface WorkspaceState {
  lastEventId: number;
  settings: WorkspaceSettings;
  projects: Record<string, Project>;
  accounts: Record<string, Account>;
  accountOrder: string[];
  pendings: Record<string, Pending[]>;
  dismissed: Record<string, string>;
  limits: Record<string, Record<string, UsageLimit>>;
  terminals: Record<string, TerminalSession>;
  assistant?: AssistantView;
}

export interface UsageLimit {
  limitType: string;
  status: string;
  utilization: number | null;
  resetsAt: string | null;
  usingOverage: boolean;
  observedAt: string;
  label?: string | null;
}

export const LIMIT_REACHED = 'rejected';
const LIMIT_HAS_ROOM = 'allowed';
const WINDOW_WITHOUT_RESET_TIME_MS = 1000 * 60 * 60; // 1 h

export function limitEndsAt(limit: UsageLimit): number {
  return limit.resetsAt === null
    ? Date.parse(limit.observedAt) + WINDOW_WITHOUT_RESET_TIME_MS
    : Date.parse(limit.resetsAt);
}

export function limitStillCounts(limit: UsageLimit, now: Date): boolean {
  return limitEndsAt(limit) > now.getTime();
}

export function emptyWorkspace(): WorkspaceState {
  return {
    lastEventId: 0,
    settings: DEFAULT_WORKSPACE_SETTINGS,
    projects: {},
    accounts: { [DEFAULT_ACCOUNT_ID]: DEFAULT_ACCOUNT },
    accountOrder: [DEFAULT_ACCOUNT_ID],
    pendings: {},
    dismissed: {},
    limits: {},
    terminals: {},
    assistant: emptyAssistantView(),
  };
}

export function applyToWorkspace(state: WorkspaceState, event: EventEnvelope): WorkspaceState {
  const next = reduce(state, event);
  return next.lastEventId === event.id ? next : { ...next, lastEventId: event.id };
}

function reduce(state: WorkspaceState, event: EventEnvelope): WorkspaceState {
  switch (event.type) {
    case 'project.registered': {
      const { project } = event.payload;
      return { ...state, projects: { ...state.projects, [project.id]: project } };
    }
    case 'project.removed': {
      const { projectId } = event.payload;
      return {
        ...state,
        projects: withoutKey(state.projects, projectId),
        pendings: withoutKey(state.pendings, projectId),
        terminals: Object.fromEntries(
          Object.entries(state.terminals).map(([id, terminal]) => [
            id,
            terminal.projectId === projectId ? { ...terminal, projectId: null } : terminal,
          ]),
        ),
      };
    }
    case 'workspace.settings_changed':
      return { ...state, settings: event.payload.settings };
    case 'pendings.changed': {
      const { projectId, pendings } = event.payload;
      if (!state.projects[projectId]) return state;
      const gone = (state.pendings[projectId] ?? [])
        .map(pendingKey)
        .filter((key) => !pendings.some((pending) => pendingKey(pending) === key));
      return {
        ...state,
        pendings: { ...state.pendings, [projectId]: pendings },
        dismissed: withoutKeys(state.dismissed, gone),
      };
    }
    case 'waiting.dismissed':
      return {
        ...state,
        dismissed: { ...state.dismissed, [event.payload.key]: event.payload.signature },
      };
    case 'waiting.restored':
      return { ...state, dismissed: withoutKeys(state.dismissed, [event.payload.key]) };
    case 'terminal.session_seen': {
      const { session } = event.payload;
      const placed = session.projectId === null || state.projects[session.projectId] !== undefined;
      return placed
        ? { ...state, terminals: { ...state.terminals, [session.id]: session } }
        : state;
    }
    case 'terminal.account_changed': {
      const { terminalId, fromAccountId, toAccountId, reason } = event.payload;
      const session = state.terminals[terminalId];
      if (!session) return state;
      const accountChange = { fromAccountId, toAccountId, reason, at: event.at };
      return {
        ...state,
        terminals: {
          ...state.terminals,
          [terminalId]: { ...session, accountId: toAccountId, accountChange },
        },
      };
    }
    case 'terminal.session_closed':
      return { ...state, terminals: withoutKey(state.terminals, event.payload.terminalId) };
    case 'account.usage_read': {
      const { accountId, windows } = event.payload;
      if (!state.accounts[accountId]) return state;
      const before = state.limits[accountId] ?? {};
      const read = Object.fromEntries(
        windows.map((window) => [
          window.limitType,
          {
            limitType: window.limitType,
            label: window.label,
            status: window.utilization >= 1 ? LIMIT_REACHED : LIMIT_HAS_ROOM,
            utilization: window.utilization,
            resetsAt: window.resetsAt,
            usingOverage: before[window.limitType]?.usingOverage ?? false,
            observedAt: event.at,
          },
        ]),
      );
      return { ...state, limits: { ...state.limits, [accountId]: { ...before, ...read } } };
    }
    case 'account.saved': {
      const { account } = event.payload;
      return {
        ...state,
        accounts: { ...state.accounts, [account.id]: account },
        accountOrder: state.accountOrder.includes(account.id)
          ? state.accountOrder
          : [...state.accountOrder, account.id],
      };
    }
    case 'account.removed': {
      const { accountId } = event.payload;
      if (accountId === DEFAULT_ACCOUNT_ID) return state;
      return {
        ...state,
        accounts: withoutKey(state.accounts, accountId),
        accountOrder: state.accountOrder.filter((id) => id !== accountId),
        limits: withoutKey(state.limits, accountId),
      };
    }
    case 'accounts.ordered': {
      const known = event.payload.accountIds.filter((id) => state.accounts[id] !== undefined);
      const missing = state.accountOrder.filter((id) => !known.includes(id));
      return { ...state, accountOrder: [...new Set([...known, ...missing])] };
    }
    case 'assistant.status_changed':
    case 'assistant.caption':
    case 'assistant.persona_loaded':
    case 'assistant.window_assistant_changed':
    case 'assistant.gate.proposed':
    case 'assistant.gate.shown':
    case 'assistant.gate.read_out':
    case 'assistant.gate.decided':
    case 'assistant.gate.expired':
    case 'assistant.gate.executed':
      return { ...state, assistant: applyToAssistant(assistantViewOf(state), event) };
    default:
      return state;
  }
}

function withoutKey<T>(records: Record<string, T>, key: string): Record<string, T> {
  const { [key]: _removed, ...rest } = records;
  return rest;
}

function withoutKeys(record: Record<string, string>, keys: string[]): Record<string, string> {
  if (keys.length === 0) return record;
  return Object.fromEntries(Object.entries(record).filter(([key]) => !keys.includes(key)));
}

export function limitsInEffect(
  state: Pick<WorkspaceState, 'limits'>,
  accountId: string,
  now: Date,
): UsageLimit[] {
  return Object.values(state.limits[accountId] ?? {})
    .filter((limit) => limitStillCounts(limit, now))
    .sort((a, b) => a.limitType.localeCompare(b.limitType));
}

export function accountsInOrder(
  state: Pick<WorkspaceState, 'accounts' | 'accountOrder'>,
): Account[] {
  return state.accountOrder.flatMap((id) => {
    const account = state.accounts[id];
    return account ? [account] : [];
  });
}

export function pendingKey(pending: Pick<Pending, 'projectId' | 'id'>): string {
  return `${pending.projectId}:${pending.id}`;
}

export function pendingSignature(pending: Pending): string {
  const { kind, reference, title, count, detail } = pending;
  return JSON.stringify([kind, reference, title, count, detail]);
}

function isDismissed(state: Pick<WorkspaceState, 'dismissed'>, pending: Pending): boolean {
  return state.dismissed[pendingKey(pending)] === pendingSignature(pending);
}

type WithPendings = Pick<WorkspaceState, 'pendings' | 'projects' | 'dismissed'>;

function everyPending(state: Pick<WorkspaceState, 'pendings' | 'projects'>): Pending[] {
  return Object.values(state.projects)
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((project) => state.pendings[project.id] ?? []);
}

export function pendingsInOrder(state: WithPendings): Pending[] {
  return everyPending(state).filter((pending) => !isDismissed(state, pending));
}

export function dismissedPendings(state: WithPendings): Pending[] {
  return everyPending(state).filter((pending) => isDismissed(state, pending));
}

export interface PanelWaiting {
  kind: 'account_signed_out';
  id: string;
  accountId: string;
  label: string;
}

type WithAccounts = Pick<WorkspaceState, 'accounts' | 'accountOrder'>;

export function panelWaiting(
  state: WithAccounts & Pick<WorkspaceState, 'dismissed'>,
): PanelWaiting[] {
  return everyPanelWaiting(state).filter(
    (waiting) => state.dismissed[waiting.id] !== panelWaitingSignature(waiting),
  );
}

export function panelWaitingSignature(waiting: PanelWaiting): string {
  return waiting.label;
}

function everyPanelWaiting(state: WithAccounts): PanelWaiting[] {
  return accountsInOrder(state)
    .filter((account) => account.enabled && account.configDirectory !== null && !account.identity)
    .map((account) => ({
      kind: 'account_signed_out',
      id: `account_signed_out:${account.id}`,
      accountId: account.id,
      label: account.label,
    }));
}

export function waitingSignature(state: WorkspaceState, key: string): string | null {
  const pending = everyPending(state).find((candidate) => pendingKey(candidate) === key);
  if (pending) return pendingSignature(pending);
  const waiting = everyPanelWaiting(state).find((candidate) => candidate.id === key);
  return waiting ? panelWaitingSignature(waiting) : null;
}

export function waitingCount(
  state: Pick<
    WorkspaceState,
    'pendings' | 'projects' | 'accounts' | 'accountOrder' | 'dismissed' | 'terminals'
  >,
): number {
  const fromTerminals = Object.values(state.terminals).filter(
    (terminal) => terminal.waiting !== null,
  ).length;
  return pendingsInOrder(state).length + fromTerminals + panelWaiting(state).length;
}
