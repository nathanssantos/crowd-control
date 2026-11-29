import { speakable } from '../dictation/recording.ts';
import {
  dismissedPendings,
  pendingKey,
  pendingsInOrder,
  waitingTerminals,
  type WaitingTerminal,
  type WorkspaceState,
} from '@crowd-control/core';
import type { Pending, TerminalWait } from '@crowd-control/protocol';
import { lookUp, PENDING_KINDS, sentences, TEXTS, WAIT_KINDS, type Warner } from './labels.ts';
import { PlaceGroups, placeOfProject, placeOfSession } from './places.ts';
import type { ViewNode } from './view-node.ts';

type NeedsYouState = Pick<WorkspaceState, 'projects' | 'pendings' | 'terminals' | 'dismissed'>;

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

export type SetupNeeds = Readonly<Record<string, number>>;

function projectsNeedingSetup(workspace: NeedsYouState, setupNeeds: SetupNeeds) {
  return Object.values(workspace.projects).flatMap((project) => {
    const missing = setupNeeds[project.id] ?? 0;
    return missing > 0 ? [{ project, missing }] : [];
  });
}

export function waitingCount(workspace: NeedsYouState, setupNeeds: SetupNeeds = {}): number {
  return (
    waitingTerminals(workspace).length +
    pendingsInOrder(workspace).length +
    projectsNeedingSetup(workspace, setupNeeds).length
  );
}

export function needsYouNodes(
  workspace: NeedsYouState,
  options: { log: Warner; setupNeeds?: SetupNeeds },
): ViewNode[] {
  const { log, setupNeeds = {} } = options;
  const groups = new PlaceGroups();
  for (const { project, missing } of projectsNeedingSetup(workspace, setupNeeds)) {
    groups.add(placeOfProject(project), setupNode(project.id, missing));
  }
  for (const session of waitingTerminals(workspace)) {
    groups.add(placeOfSession(session, workspace), waitingNode(session, log));
  }
  const shown = new Set(pendingsInOrder(workspace).map(pendingKey));
  for (const project of Object.values(workspace.projects)) {
    for (const pending of workspace.pendings[project.id] ?? []) {
      if (shown.has(pendingKey(pending))) {
        groups.add(placeOfProject(project), pendingNode(pending, log));
      }
    }
  }
  const nodes = groups.nodes(TEXTS.waitingInPlace);
  const dismissedKeys = new Set(dismissedPendings(workspace).map(pendingKey));
  const dismissed = Object.values(workspace.projects).flatMap((project) =>
    (workspace.pendings[project.id] ?? [])
      .filter((pending) => dismissedKeys.has(pendingKey(pending)))
      .map((pending) => dismissedNode({ pending, projectName: project.name, log })),
  );
  if (dismissed.length === 0) return nodes;
  const description = String(dismissed.length);
  return [
    ...nodes,
    {
      id: 'dismissed',
      label: TEXTS.dismissedGroup,
      description,
      tooltip: TEXTS.dismissedHint,
      accessibleLabel: sentences([TEXTS.dismissedGroup, description]),
      icon: 'eye-closed',
      role: 'dismissed_group',
      collapsed: true,
      children: dismissed,
    },
  ];
}

function waitingNode(session: WaitingTerminal, log: Warner): ViewNode {
  const { waiting } = session;
  const kind = lookUp({ labels: WAIT_KINDS, value: waiting.kind, fallback: WAIT_KINDS.other, log });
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
    icon: lookUp({ labels: WAIT_ICONS, value: waiting.kind, fallback: FALLBACK_ICON, log }),
    children: [],
    role: 'waiting_session',
    action: { kind: 'go_to_terminal', terminalId: session.id },
    ...(speakable(session) ? { speakTo: session.id } : {}),
  };
}

function pendingNode(pending: Pending, log: Warner): ViewNode {
  const kind = lookUp({
    labels: PENDING_KINDS,
    value: pending.kind,
    fallback: TEXTS.pendingOther,
    log,
  });
  const details = [pending.detail, pending.url].filter((line): line is string => line !== null);
  return {
    id: `pending:${pending.projectId}:${pending.id}`,
    label: pending.title,
    description: `${kind} · ${pending.reference}`,
    tooltip: [pending.title, `${kind} · ${pending.reference}`, ...details].join('\n'),
    accessibleLabel: `${kind}: ${pending.title}, ${pending.reference}`,
    icon: lookUp({ labels: PENDING_ICONS, value: pending.source, fallback: FALLBACK_ICON, log }),
    children: [],
    role: 'pending',
    waitingKey: pendingKey(pending),
    ...actionOfPending(pending),
  };
}

function actionOfPending(pending: Pending): Pick<ViewNode, 'action'> {
  if (pending.source === 'loops') {
    return {
      action: {
        kind: 'open_screen',
        screen: { kind: 'loop', projectId: pending.projectId, scope: pending.reference },
      },
    };
  }
  return pending.url === null ? {} : { action: { kind: 'open_url', url: pending.url } };
}

function setupNode(projectId: string, missing: number): ViewNode {
  const description = missing === 1 ? '1 item falta' : `${String(missing)} itens faltam`;
  return {
    id: `setup:${projectId}`,
    label: TEXTS.setupNeeded,
    description,
    tooltip: `${TEXTS.setupNeeded}: ${description}.`,
    accessibleLabel: sentences([TEXTS.setupNeeded, description]),
    icon: 'tools',
    action: { kind: 'open_screen', screen: { kind: 'project_setup', projectId } },
    children: [],
  };
}

function dismissedNode(options: { pending: Pending; projectName: string; log: Warner }): ViewNode {
  const { pending, projectName, log } = options;
  const node = pendingNode(pending, log);
  return {
    ...node,
    id: `dismissed:${pending.projectId}:${pending.id}`,
    description: `${projectName} · ${node.description}`,
    accessibleLabel: sentences([node.accessibleLabel, projectName, TEXTS.dismissedOne]),
    role: 'dismissed_pending',
  };
}
