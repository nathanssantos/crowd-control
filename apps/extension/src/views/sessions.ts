import { accountMoveFor, terminalsOf, type WorkspaceState } from '@crowd-control/core';
import type { TerminalSession } from '@crowd-control/protocol';
import { speakable } from '../dictation/recording.ts';
import { lookUp, sentences, SESSION_STATES, TEXTS, type Warner } from './labels.ts';
import { PlaceGroups, placeOfProject, placeOfSession } from './places.ts';
import { accountName } from './usage.ts';
import { type Clock, clockTime, fullTime, type ViewNode } from './view-node.ts';

type SessionsState = Pick<
  WorkspaceState,
  'projects' | 'terminals' | 'accounts' | 'accountOrder' | 'limits' | 'settings'
>;

const STATE_ICONS: Readonly<Record<TerminalSession['state'], string>> = {
  working: 'sync~spin',
  waiting: 'bell-dot',
  idle: 'check',
  failed: 'error',
  unknown: 'question',
};

export interface AttachedSession {
  sessionId: string;
  assistantName: string;
}

export interface SessionsContext {
  clock: Clock;
  log: Warner;
  attachedTo?: AttachedSession | null;
}

export function sessionsNodes(workspace: SessionsState, context: SessionsContext): ViewNode[] {
  const groups = new PlaceGroups();
  for (const project of Object.values(workspace.projects)) {
    for (const session of terminalsOf(workspace, project.id)) {
      groups.add(placeOfProject(project), sessionNode({ session, workspace }, context));
    }
  }
  const outsideProjects = Object.values(workspace.terminals)
    .filter(
      (session) =>
        session.projectId === null || !Object.hasOwn(workspace.projects, session.projectId),
    )
    .sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
  for (const session of outsideProjects) {
    groups.add(placeOfSession(session, workspace), sessionNode({ session, workspace }, context));
  }
  return groups.nodes(TEXTS.sessionsInPlace);
}

interface SessionInWorkspace {
  session: TerminalSession;
  workspace: SessionsState;
}

function moveOf({ session, workspace }: SessionInWorkspace, now: Date): string[] {
  const move = accountMoveFor(workspace, { session, now });
  const target = move ? workspace.accounts[move.toAccountId] : undefined;
  if (!move || !target) return [];
  const name = accountName(target);
  return [
    move.when === 'turn_end' ? `troca para ${name} no fim do turno` : `trocando para ${name}`,
  ];
}

function sessionNode(entry: SessionInWorkspace, context: SessionsContext): ViewNode {
  const { session } = entry;
  const { clock, log, attachedTo = null } = context;
  const state = lookUp({
    labels: SESSION_STATES,
    value: session.state,
    fallback: SESSION_STATES.unknown,
    log,
  });
  const move = moveOf(entry, clock.now);
  const title = session.title ?? TEXTS.untitledSession;
  const when = clockTime(session.lastActivityAt, clock);
  const agents = session.agents.length > 0 ? [TEXTS.subagents(session.agents.length)] : [];
  const waiting = session.waiting ? [session.waiting.text] : [];
  const attachedName = attachedTo?.sessionId === session.id ? [attachedTo.assistantName] : [];
  return {
    id: `session:${session.id}`,
    label: [...attachedName, title].join(' · '),
    description: [state, when, ...agents, ...move].join(' · '),
    tooltip: [
      title,
      [state, ...agents, ...move].join(' · '),
      ...waiting,
      `${TEXTS.lastActivity}: ${fullTime(session.lastActivityAt, clock)}`,
      `${TEXTS.folder}: ${session.directory}`,
    ].join('\n'),
    accessibleLabel: sentences([
      title,
      state,
      ...waiting,
      `${TEXTS.lastActivity} ${when}`,
      ...agents,
      ...move,
      ...attachedName.map((name) => TEXTS.attachedTo(name)),
    ]),
    icon: lookUp({ labels: STATE_ICONS, value: session.state, fallback: STATE_ICONS.unknown, log }),
    children: [],
    ...(speakable(session) ? { speakTo: session.id } : {}),
    assistantTarget: { sessionId: session.id, directory: session.directory },
  };
}
