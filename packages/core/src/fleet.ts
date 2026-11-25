import type { RequestState, SessionState, TerminalSession } from '@crowd-control/protocol';
import { type HeavyWorkView, instantOfHour } from './fleet-records.ts';
import type { ProjectView, RequestView, SessionSummary, WorkspaceState } from './workspace.ts';

export type { HeavyWorkState, HeavyWorkView } from './fleet-records.ts';

const WORKING: SessionState = 'working';
const QUEUED: RequestState = 'queued';
const DAYS_PER_WEEK = 7;
const MONDAY = 1;

function agentsOf(session: Pick<SessionSummary, 'state' | 'runningAgentIds'>): number {
  return (session.state === WORKING ? 1 : 0) + session.runningAgentIds.length;
}

export function runningAgents(state: Pick<WorkspaceState, 'sessions'>): number {
  return Object.values(state.sessions).reduce((total, session) => total + agentsOf(session), 0);
}

export interface MachineBudget {
  running: number;
  limit: number | null;
  full: boolean;
}

export function machineBudget(state: Pick<WorkspaceState, 'sessions' | 'settings'>): MachineBudget {
  const running = runningAgents(state);
  const limit = state.settings.maxAgentsAtOnce ?? null;
  return { running, limit, full: limit !== null && running >= limit };
}

export function requestsInLine(state: Pick<WorkspaceState, 'requests'>): RequestView[] {
  return Object.values(state.requests)
    .filter((request) => request.state === QUEUED)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

export function heavyWorkInOrder(state: Pick<WorkspaceState, 'heavyWork'>): HeavyWorkView[] {
  return Object.values(state.heavyWork).sort((a, b) => {
    if (a.state !== b.state) return a.state === 'running' ? -1 : 1;
    return a.since.localeCompare(b.since);
  });
}

export function holdersOf(
  state: Pick<WorkspaceState, 'heavyWork'>,
  waiting: Pick<HeavyWorkView, 'toolUseId' | 'resources'>,
): HeavyWorkView[] {
  return heavyWorkInOrder(state).filter(
    (work) =>
      work.state === 'running' &&
      work.toolUseId !== waiting.toolUseId &&
      work.resources.some((resource) => waiting.resources.includes(resource)),
  );
}

export function terminalsOf(
  state: Pick<WorkspaceState, 'terminals'>,
  projectId: string,
): TerminalSession[] {
  return Object.values(state.terminals)
    .filter((terminal) => terminal.projectId === projectId)
    .sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt) || a.id.localeCompare(b.id));
}

export interface WaitingTerminal extends TerminalSession {
  waiting: NonNullable<TerminalSession['waiting']>;
}

export function waitingTerminals(state: Pick<WorkspaceState, 'terminals'>): WaitingTerminal[] {
  return Object.values(state.terminals)
    .filter((terminal): terminal is WaitingTerminal => terminal.waiting !== null)
    .sort((a, b) => a.waiting.since.localeCompare(b.waiting.since) || a.id.localeCompare(b.id));
}

export function startOfWeek(now: Date): Date {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const daysSinceMonday = (start.getDay() - MONDAY + DAYS_PER_WEEK) % DAYS_PER_WEEK;
  start.setDate(start.getDate() - daysSinceMonday);
  return start;
}

export function weekCost(
  state: Pick<WorkspaceState, 'costs'>,
  projectId: string,
  now: Date,
): number {
  const since = startOfWeek(now).getTime();
  return Object.entries(state.costs[projectId] ?? {}).reduce(
    (total, [hour, costUsd]) => (instantOfHour(hour) >= since ? total + costUsd : total),
    0,
  );
}

export interface ProjectOverview {
  project: ProjectView;
  working: number;
  waiting: number;
  failed: number;
  stopped: SessionSummary[];
  queued: number;
  agents: number;
  terminals: TerminalSession[];
  weekCostUsd: number;
}

export function projectOverviews(state: WorkspaceState, now: Date): ProjectOverview[] {
  const queued = requestsInLine(state);
  return Object.values(state.projects)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((project) => {
      const sessions = Object.values(state.sessions).filter(
        (session) => session.projectId === project.id,
      );
      const inState = (wanted: SessionState) =>
        sessions.filter((session) => session.state === wanted);
      return {
        project,
        working: inState('working').length,
        waiting: inState('waiting').length,
        failed: inState('failed').length,
        stopped: inState('stopped').sort((a, b) =>
          b.lastActivityAt.localeCompare(a.lastActivityAt),
        ),
        queued: queued.filter((request) => request.projectId === project.id).length,
        agents: runningAgents({
          sessions: Object.fromEntries(sessions.map((session) => [session.id, session])),
        }),
        terminals: terminalsOf(state, project.id),
        weekCostUsd: weekCost(state, project.id, now),
      };
    });
}

export interface FleetTotals {
  agents: number;
  weekCostUsd: number;
}

export function fleetTotals(overviews: readonly ProjectOverview[]): FleetTotals {
  return overviews.reduce(
    (totals, overview) => ({
      agents: totals.agents + overview.agents,
      weekCostUsd: totals.weekCostUsd + overview.weekCostUsd,
    }),
    { agents: 0, weekCostUsd: 0 },
  );
}
