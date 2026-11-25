import {
  type Account,
  type AttentionItem,
  DEFAULT_ACCOUNT,
  DEFAULT_ACCOUNT_ID,
  DEFAULT_WORKSPACE_SETTINGS,
  type EffortLevel,
  type EventEnvelope,
  type EventPayload,
  type Pending,
  type Project,
  type Request,
  type RequestInLine,
  type RequestState,
  type SessionProfile,
  type SessionState,
  type TerminalSession,
  type WorkspaceSettings,
} from '@crowd-control/protocol';
import {
  type CostsByHour,
  type HeavyWorkView,
  terminalsWithout,
  withCost,
  withHeavyWork,
  withoutKey,
} from './fleet-records.ts';

export interface ProjectView extends Project {
  mainSessionId: string | null;
}

export interface RateLimitNotice {
  status: string;
  resetsAt: string | null;
}

export interface SessionSummary {
  id: string;
  projectId: string;
  title: string;
  main: boolean;
  state: SessionState;
  startedAt: string;
  lastActivityAt: string;
  claudeSessionId: string | null;
  model: string | null;
  effort: string | null;
  permissionMode: string | null;
  authentication: string | null;
  costUsd: number;
  preview: string;
  runningAgentIds: string[];
  runningBackgroundIds: string[];
  rateLimit: RateLimitNotice | null;
  accountId: string | null;
  forkOnResume: boolean;
  directory?: string | null;
  profile: SessionProfile | null;
  chosenModel: string | null;
  chosenEffort: EffortLevel | null;
  estimate: RequestEstimate | null;
}

export interface RequestEstimate {
  minutes: number;
  note: string;
  saidAt: string;
  endsAt: string;
}

export interface EngineInForce {
  model: string | null;
  effort: string | null;
  effortObserved: boolean;
}

export function engineInForce(
  session: Pick<SessionSummary, 'model' | 'effort' | 'chosenModel' | 'chosenEffort'>,
  observed: { model: string | null; effort: string | null } | null = null,
): EngineInForce {
  const effort = observed?.effort ?? session.effort;
  return {
    model: observed?.model ?? session.model ?? session.chosenModel,
    effort: effort ?? session.chosenEffort,
    effortObserved: effort !== null,
  };
}

export interface RequestView extends Request {
  state: RequestState;
  inLine?: RequestInLine;
}

export interface WorkspaceState {
  lastEventId: number;
  settings: WorkspaceSettings;
  projects: Record<string, ProjectView>;
  sessions: Record<string, SessionSummary>;
  requests: Record<string, RequestView>;
  attention: Record<string, AttentionItem>;
  accounts: Record<string, Account>;
  accountOrder: string[];
  pendings: Record<string, Pending[]>;
  dismissed: Record<string, string>;
  limits: Record<string, Record<string, UsageLimit>>;
  terminals: Record<string, TerminalSession>;
  heavyWork: Record<string, HeavyWorkView>;
  costs: Record<string, CostsByHour>;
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

export const UNKNOWN_LIMIT = 'unknown';
const MINUTE_MS = 1000 * 60; // 1 min
const WORK_IS_OVER: ReadonlySet<SessionState> = new Set(['idle', 'stopped', 'failed']);
export const LIMIT_REACHED = 'rejected';
const LIMIT_HAS_ROOM = 'allowed';
const WINDOW_WITHOUT_RESET_TIME_MS = 1000 * 60 * 60; // 1 h

export function limitStillCounts(limit: UsageLimit, now: Date): boolean {
  const until =
    limit.resetsAt === null
      ? Date.parse(limit.observedAt) + WINDOW_WITHOUT_RESET_TIME_MS
      : Date.parse(limit.resetsAt);
  return until > now.getTime();
}

export const PREVIEW_LENGTH = 160;

export function emptyWorkspace(): WorkspaceState {
  return {
    lastEventId: 0,
    settings: DEFAULT_WORKSPACE_SETTINGS,
    projects: {},
    sessions: {},
    requests: {},
    attention: {},
    accounts: { [DEFAULT_ACCOUNT_ID]: DEFAULT_ACCOUNT },
    accountOrder: [DEFAULT_ACCOUNT_ID],
    pendings: {},
    dismissed: {},
    limits: {},
    terminals: {},
    heavyWork: {},
    costs: {},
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
      const mainSessionId = state.projects[project.id]?.mainSessionId ?? null;
      return {
        ...state,
        projects: { ...state.projects, [project.id]: { ...project, mainSessionId } },
      };
    }
    case 'workspace.settings_changed':
      return { ...state, settings: event.payload.settings };
    case 'project.removed': {
      const { projectId } = event.payload;
      const { [projectId]: _removed, ...projects } = state.projects;
      const sessionIds = new Set(
        Object.values(state.sessions)
          .filter((session) => session.projectId === projectId)
          .map((session) => session.id),
      );
      return {
        ...state,
        projects,
        sessions: without(state.sessions, (session) => sessionIds.has(session.id)),
        requests: without(state.requests, (request) => request.projectId === projectId),
        attention: without(state.attention, (item) => item.projectId === projectId),
        pendings: Object.fromEntries(
          Object.entries(state.pendings).filter(([id]) => id !== projectId),
        ),
        terminals: terminalsWithout(state.terminals, projectId),
        heavyWork: without(state.heavyWork, (work) => work.projectId === projectId),
        costs: withoutKey(state.costs, projectId),
      };
    }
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
    case 'request.created': {
      const { request, inLine } = event.payload;
      const view: RequestView = { ...request, state: 'queued', ...(inLine ? { inLine } : {}) };
      return { ...state, requests: { ...state.requests, [request.id]: view } };
    }
    case 'request.state_changed': {
      const request = state.requests[event.payload.requestId];
      if (!request) return state;
      return {
        ...state,
        requests: { ...state.requests, [request.id]: { ...request, state: event.payload.state } },
      };
    }
    case 'session.started': {
      const { sessionId, projectId, title, main, startedAt, claudeSessionId, forkOnResume } =
        event.payload;
      const { directory } = event.payload;
      const session: SessionSummary = {
        id: sessionId,
        projectId,
        title,
        main,
        state: 'idle',
        startedAt,
        lastActivityAt: event.at,
        claudeSessionId: claudeSessionId ?? null,
        model: null,
        effort: null,
        permissionMode: null,
        authentication: null,
        costUsd: 0,
        preview: '',
        runningAgentIds: [],
        runningBackgroundIds: [],
        rateLimit: null,
        accountId: null,
        forkOnResume: forkOnResume === true,
        directory: directory ?? null,
        profile: null,
        chosenModel: null,
        chosenEffort: null,
        estimate: null,
      };
      const project = state.projects[projectId];
      const projects =
        main && project
          ? { ...state.projects, [projectId]: { ...project, mainSessionId: sessionId } }
          : state.projects;
      return { ...state, projects, sessions: { ...state.sessions, [sessionId]: session } };
    }
    case 'session.initialized':
      return patchSession(state, event, {
        claudeSessionId: event.payload.claudeSessionId,
        forkOnResume: false,
        model: event.payload.model,
        effort: event.payload.effort ?? state.sessions[event.payload.sessionId]?.effort ?? null,
        permissionMode: event.payload.permissionMode,
        authentication: event.payload.authentication,
      });
    case 'session.state_changed':
      return patchSession(state, event, {
        state: event.payload.state,
        ...(WORK_IS_OVER.has(event.payload.state) ? { estimate: null } : {}),
      });
    case 'session.estimated':
      return patchSession(state, event, {
        estimate: {
          minutes: event.payload.minutes,
          note: event.payload.note,
          saidAt: event.at,
          endsAt: new Date(Date.parse(event.at) + event.payload.minutes * MINUTE_MS).toISOString(),
        },
      });
    case 'session.permission_mode_changed':
      return patchSession(state, event, { permissionMode: event.payload.mode });
    case 'session.engine_chosen':
      return patchSession(state, event, {
        profile: event.payload.profile,
        chosenModel: event.payload.model,
        chosenEffort: event.payload.effort,
      });
    case 'session.failed':
      return patchSession(state, event, { state: 'failed', preview: clip(event.payload.message) });
    case 'message.user':
      return patchSession(state, event, { preview: clip(event.payload.text) });
    case 'message.assistant': {
      if (event.payload.kind !== 'text' || event.payload.agentToolUseId !== null) {
        return patchSession(state, event, {});
      }
      return patchSession(state, event, { preview: clip(event.payload.text) });
    }
    case 'agent.observed': {
      if (event.payload.agentId !== null || event.payload.agentToolUseId !== null) return state;
      const session = state.sessions[event.payload.sessionId];
      if (!session) return state;
      return patchSession(state, event, {
        model: event.payload.model ?? session.model,
        effort: event.payload.effort ?? session.effort,
      });
    }
    case 'agent.spawned': {
      const session = state.sessions[event.payload.sessionId];
      if (!session || session.runningAgentIds.includes(event.payload.agentId)) return state;
      return patchSession(state, event, {
        runningAgentIds: [...session.runningAgentIds, event.payload.agentId],
      });
    }
    case 'agent.finished': {
      const session = state.sessions[event.payload.sessionId];
      if (!session) return state;
      return patchSession(state, event, {
        runningAgentIds: session.runningAgentIds.filter((id) => id !== event.payload.agentId),
      });
    }
    case 'background.started': {
      const session = state.sessions[event.payload.sessionId];
      if (!session || session.runningBackgroundIds.includes(event.payload.taskId)) return state;
      return patchSession(state, event, {
        runningBackgroundIds: [...session.runningBackgroundIds, event.payload.taskId],
      });
    }
    case 'background.finished': {
      const session = state.sessions[event.payload.sessionId];
      if (!session) return state;
      return patchSession(state, event, {
        runningBackgroundIds: session.runningBackgroundIds.filter(
          (id) => id !== event.payload.taskId,
        ),
      });
    }
    case 'attention.raised': {
      const { item } = event.payload;
      return { ...state, attention: { ...state.attention, [item.id]: item } };
    }
    case 'attention.resolved': {
      const { [event.payload.attentionId]: _resolved, ...attention } = state.attention;
      return { ...state, attention };
    }
    case 'turn.finished': {
      const session = state.sessions[event.payload.sessionId];
      if (!session) return state;
      return {
        ...patchSession(state, event, { costUsd: session.costUsd + event.payload.costUsd }),
        costs: withCost(state.costs, session.projectId, event.at, event.payload.costUsd),
      };
    }
    case 'heavy.queued':
      return {
        ...state,
        heavyWork: withHeavyWork(state.heavyWork, event.payload, 'waiting', event.at),
      };
    case 'heavy.started':
      return {
        ...state,
        heavyWork: withHeavyWork(state.heavyWork, event.payload, 'running', event.at),
      };
    case 'heavy.finished':
      return { ...state, heavyWork: withoutKey(state.heavyWork, event.payload.toolUseId) };
    case 'terminal.session_seen': {
      const { session } = event.payload;
      return state.projects[session.projectId]
        ? { ...state, terminals: { ...state.terminals, [session.id]: session } }
        : state;
    }
    case 'terminal.session_closed':
      return { ...state, terminals: withoutKey(state.terminals, event.payload.terminalId) };
    case 'usage.rate_limited': {
      const limitType = event.payload.limitType ?? UNKNOWN_LIMIT;
      const accountId =
        event.payload.accountId ??
        state.sessions[event.payload.sessionId]?.accountId ??
        DEFAULT_ACCOUNT_ID;
      const patched = patchSession(state, event, {
        rateLimit: { status: event.payload.status, resetsAt: event.payload.resetsAt },
      });
      if (saysNothingAboutTheLimit(event.payload)) {
        const { [UNKNOWN_LIMIT]: _unknown, ...known } = patched.limits[accountId] ?? {};
        return { ...patched, limits: { ...patched.limits, [accountId]: known } };
      }
      const lastReading = patched.limits[accountId]?.[limitType];
      const readingOfThisWindow =
        lastReading && limitStillCounts(lastReading, new Date(event.at)) ? lastReading : null;
      return {
        ...patched,
        limits: {
          ...patched.limits,
          [accountId]: {
            ...patched.limits[accountId],
            [limitType]: {
              limitType,
              ...(readingOfThisWindow?.label == null ? {} : { label: readingOfThisWindow.label }),
              status: event.payload.status,
              utilization: event.payload.utilization ?? readingOfThisWindow?.utilization ?? null,
              resetsAt: event.payload.resetsAt,
              usingOverage: event.payload.usingOverage === true,
              observedAt: event.at,
            },
          },
        },
      };
    }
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
    case 'session.account_changed':
      return patchSession(state, event, { accountId: event.payload.accountId });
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
        accounts: without(state.accounts, (account) => account.id === accountId),
        accountOrder: state.accountOrder.filter((id) => id !== accountId),
        limits: Object.fromEntries(Object.entries(state.limits).filter(([id]) => id !== accountId)),
      };
    }
    case 'accounts.ordered': {
      const known = event.payload.accountIds.filter((id) => state.accounts[id] !== undefined);
      const missing = state.accountOrder.filter((id) => !known.includes(id));
      return { ...state, accountOrder: [...new Set([...known, ...missing])] };
    }
    default:
      return state;
  }
}

function patchSession(
  state: WorkspaceState,
  event: EventEnvelope & { payload: { sessionId: string } },
  patch: Partial<SessionSummary>,
): WorkspaceState {
  const session = state.sessions[event.payload.sessionId];
  if (!session) return state;
  return {
    ...state,
    sessions: {
      ...state.sessions,
      [session.id]: { ...session, ...patch, lastActivityAt: event.at },
    },
  };
}

function without<T>(
  records: Record<string, T>,
  removed: (record: T) => boolean,
): Record<string, T> {
  return Object.fromEntries(Object.entries(records).filter(([, record]) => !removed(record)));
}

function clip(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > PREVIEW_LENGTH ? `${flat.slice(0, PREVIEW_LENGTH - 1)}…` : flat;
}

export function openAttentionOf(state: WorkspaceState, sessionId: string): AttentionItem[] {
  return Object.values(state.attention).filter((item) => item.sessionId === sessionId);
}

export function attentionInOrder(state: WorkspaceState): AttentionItem[] {
  return Object.values(state.attention).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function saysNothingAboutTheLimit(notice: EventPayload<'usage.rate_limited'>): boolean {
  return (
    (notice.limitType ?? null) === null &&
    notice.status === LIMIT_HAS_ROOM &&
    (notice.utilization ?? null) === null &&
    notice.usingOverage !== true
  );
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

export type PanelWaiting =
  | { kind: 'session_failed'; id: string; sessionId: string; projectId: string; title: string }
  | { kind: 'account_signed_out'; id: string; accountId: string; label: string };

const SESSION_FAILED: SessionState = 'failed';

export function panelWaiting(
  state: Pick<WorkspaceState, 'sessions' | 'accounts' | 'accountOrder' | 'dismissed'>,
): PanelWaiting[] {
  return everyPanelWaiting(state).filter(
    (waiting) => state.dismissed[waiting.id] !== panelWaitingSignature(waiting, state),
  );
}

export function panelWaitingSignature(
  waiting: PanelWaiting,
  state: Pick<WorkspaceState, 'sessions'>,
): string {
  return waiting.kind === 'session_failed'
    ? (state.sessions[waiting.sessionId]?.lastActivityAt ?? '')
    : waiting.label;
}

function everyPanelWaiting(
  state: Pick<WorkspaceState, 'sessions' | 'accounts' | 'accountOrder'>,
): PanelWaiting[] {
  const failed = Object.values(state.sessions)
    .filter((session) => session.state === SESSION_FAILED)
    .sort((a, b) => a.lastActivityAt.localeCompare(b.lastActivityAt))
    .map((session): PanelWaiting => ({
      kind: 'session_failed',
      id: `session_failed:${session.id}`,
      sessionId: session.id,
      projectId: session.projectId,
      title: session.title,
    }));
  const signedOut = accountsInOrder(state)
    .filter((account) => account.enabled && account.configDirectory !== null && !account.identity)
    .map((account): PanelWaiting => ({
      kind: 'account_signed_out',
      id: `account_signed_out:${account.id}`,
      accountId: account.id,
      label: account.label,
    }));
  return [...failed, ...signedOut];
}

export function waitingSignature(state: WorkspaceState, key: string): string | null {
  const pending = everyPending(state).find((candidate) => pendingKey(candidate) === key);
  if (pending) return pendingSignature(pending);
  const waiting = everyPanelWaiting(state).find((candidate) => candidate.id === key);
  return waiting ? panelWaitingSignature(waiting, state) : null;
}

export function waitingCount(
  state: Pick<
    WorkspaceState,
    | 'attention'
    | 'pendings'
    | 'projects'
    | 'sessions'
    | 'accounts'
    | 'accountOrder'
    | 'dismissed'
    | 'terminals'
  >,
): number {
  const fromTerminals = Object.values(state.terminals).filter(
    (terminal) => terminal.waiting !== null,
  ).length;
  return (
    Object.keys(state.attention).length +
    pendingsInOrder(state).length +
    fromTerminals +
    panelWaiting(state).length
  );
}

function withoutKeys(record: Record<string, string>, keys: string[]): Record<string, string> {
  if (keys.length === 0) return record;
  return Object.fromEntries(Object.entries(record).filter(([key]) => !keys.includes(key)));
}
