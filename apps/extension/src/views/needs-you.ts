import type { WorkspaceState } from '@crowd-control/core';
import type { Pending, TerminalSession, TerminalWait } from '@crowd-control/protocol';
import { lookUp, PENDING_KINDS, sentences, TEXTS, WAIT_KINDS, type Warner } from './labels.ts';
import { PlaceGroups, placeOfProject, placeOfSession } from './places.ts';
import type { ViewNode } from './view-node.ts';

type NeedsYouState = Pick<WorkspaceState, 'projects' | 'pendings' | 'terminals'>;

const WAIT_ICONS: Readonly<Record<TerminalWait['kind'], string>> = {
  question: 'question',
  permission: 'shield',
  other: 'bell',
};

const PENDING_ICONS: Readonly<Record<Pending['source'], string>> = {
  code: 'git-pull-request',
  tasks: 'tasklist',
  loops: 'sync',
};

const FALLBACK_ICON = 'bell';

function waitingSessions(workspace: Pick<WorkspaceState, 'terminals'>): WaitingSession[] {
  return Object.values(workspace.terminals)
    .filter((session): session is WaitingSession => session.waiting !== null)
    .sort((a, b) => a.waiting.since.localeCompare(b.waiting.since));
}

function pendingsOfProjects(workspace: Pick<WorkspaceState, 'projects' | 'pendings'>): Pending[] {
  return Object.keys(workspace.projects).flatMap(
    (projectId) => workspace.pendings[projectId] ?? [],
  );
}

export function waitingCount(workspace: NeedsYouState): number {
  return waitingSessions(workspace).length + pendingsOfProjects(workspace).length;
}

export function needsYouNodes(workspace: NeedsYouState, log: Warner): ViewNode[] {
  const groups = new PlaceGroups();
  for (const session of waitingSessions(workspace)) {
    groups.add(placeOfSession(session, workspace), waitingNode(session, log));
  }
  for (const project of Object.values(workspace.projects)) {
    for (const pending of workspace.pendings[project.id] ?? []) {
      groups.add(placeOfProject(project), pendingNode(pending, log));
    }
  }
  return groups.nodes(TEXTS.waitingInPlace);
}

type WaitingSession = TerminalSession & { waiting: TerminalWait };

function waitingNode(session: WaitingSession, log: Warner): ViewNode {
  const { waiting } = session;
  const kind = lookUp(WAIT_KINDS, waiting.kind, WAIT_KINDS.other, log);
  const title = session.title ?? TEXTS.untitledSession;
  const label = waiting.text.split('\n')[0]?.trim() || `${kind} no terminal`;
  const options =
    waiting.options.length > 0 ? [`${TEXTS.options}: ${waiting.options.join(', ')}`] : [];
  return {
    id: `waiting:${session.id}`,
    label,
    description: title,
    tooltip: [title, `${kind}: ${waiting.text}`, ...options, TEXTS.answerInTheTerminal].join('\n'),
    accessibleLabel: sentences([`${kind}: ${label}`, ...options, `Sessão ${title}`]),
    icon: lookUp(WAIT_ICONS, waiting.kind, FALLBACK_ICON, log),
    children: [],
  };
}

function pendingNode(pending: Pending, log: Warner): ViewNode {
  const kind = lookUp(PENDING_KINDS, pending.kind, TEXTS.pendingOther, log);
  const details = [pending.detail, pending.url].filter((line): line is string => line !== null);
  return {
    id: `pending:${pending.projectId}:${pending.id}`,
    label: pending.title,
    description: `${kind} · ${pending.reference}`,
    tooltip: [pending.title, `${kind} · ${pending.reference}`, ...details].join('\n'),
    accessibleLabel: `${kind}: ${pending.title}, ${pending.reference}`,
    icon: lookUp(PENDING_ICONS, pending.source, FALLBACK_ICON, log),
    children: [],
  };
}
