import {
  dismissedPendings,
  panelWaiting,
  type PanelWaiting,
  type ProjectView,
  type RequestView,
  type SessionSummary,
  terminalsOf,
  type WorkspaceState,
} from '@crowd-control/core';
import type { RequestState, TerminalSession } from '@crowd-control/protocol';

const OPEN_REQUEST_STATES: readonly RequestState[] = ['queued', 'running', 'waiting'];
const RECENT_FINISHED_REQUESTS = 5;

export function projectsInOrder(workspace: WorkspaceState): ProjectView[] {
  return Object.values(workspace.projects).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

function newestFirst(a: { createdAt: string }, b: { createdAt: string }): number {
  return b.createdAt.localeCompare(a.createdAt);
}

export interface RequestBoard {
  open: RequestView[];
  recentlyFinished: RequestView[];
}

export function requestBoard(workspace: WorkspaceState): RequestBoard {
  const requests = Object.values(workspace.requests).sort(newestFirst);
  return {
    open: requests.filter((request) => OPEN_REQUEST_STATES.includes(request.state)),
    recentlyFinished: requests
      .filter((request) => !OPEN_REQUEST_STATES.includes(request.state))
      .slice(0, RECENT_FINISHED_REQUESTS),
  };
}

export interface ProjectSessions {
  project: ProjectView;
  sessions: SessionSummary[];
  terminals: TerminalSession[];
}

function mainFirstThenRecent(a: SessionSummary, b: SessionSummary): number {
  if (a.main !== b.main) return a.main ? -1 : 1;
  return b.lastActivityAt.localeCompare(a.lastActivityAt);
}

export function sessionsByProject(workspace: WorkspaceState): ProjectSessions[] {
  const groups = new Map<string, SessionSummary[]>();
  for (const session of Object.values(workspace.sessions)) {
    groups.set(session.projectId, [...(groups.get(session.projectId) ?? []), session]);
  }
  return Object.values(workspace.projects)
    .flatMap((project) => {
      const sessions = (groups.get(project.id) ?? []).sort(mainFirstThenRecent);
      const terminals = terminalsOf(workspace, project.id);
      return sessions.length + terminals.length > 0 ? [{ project, sessions, terminals }] : [];
    })
    .sort((a, b) => a.project.name.localeCompare(b.project.name, 'pt-BR'));
}

export function dismissedPanelWaiting(workspace: WorkspaceState): PanelWaiting[] {
  const stillWaiting = new Set(panelWaiting(workspace).map((waiting) => waiting.id));
  return panelWaiting({ ...workspace, dismissed: {} }).filter(
    (waiting) => !stillWaiting.has(waiting.id),
  );
}

export function dismissedCount(workspace: WorkspaceState): number {
  return dismissedPendings(workspace).length + dismissedPanelWaiting(workspace).length;
}
