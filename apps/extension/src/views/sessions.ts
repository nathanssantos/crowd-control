import type { WorkspaceState } from '@crowd-control/core';
import type { TerminalSession } from '@crowd-control/protocol';
import { lookUp, sentences, SESSION_STATES, TEXTS, type Warner } from './labels.ts';
import { PlaceGroups, placeOfSession } from './places.ts';
import { type Clock, clockTime, fullTime, type ViewNode } from './view-node.ts';

const STATE_ICONS: Readonly<Record<TerminalSession['state'], string>> = {
  working: 'sync~spin',
  waiting: 'bell-dot',
  idle: 'check',
  failed: 'error',
  unknown: 'question',
};

export function sessionsNodes(
  workspace: Pick<WorkspaceState, 'projects' | 'terminals'>,
  clock: Clock,
  log: Warner,
): ViewNode[] {
  const groups = new PlaceGroups();
  const latestFirst = Object.values(workspace.terminals).sort((a, b) =>
    b.lastActivityAt.localeCompare(a.lastActivityAt),
  );
  for (const session of latestFirst) {
    const place = placeOfSession(session, workspace);
    groups.add(place, sessionNode(session, clock, log));
  }
  return groups.nodes(TEXTS.sessionsInPlace);
}

function sessionNode(session: TerminalSession, clock: Clock, log: Warner): ViewNode {
  const state = lookUp(SESSION_STATES, session.state, SESSION_STATES.unknown, log);
  const title = session.title ?? TEXTS.untitledSession;
  const when = clockTime(session.lastActivityAt, clock);
  const agents = session.agents.length > 0 ? [TEXTS.subagents(session.agents.length)] : [];
  const waiting = session.waiting ? [session.waiting.text] : [];
  return {
    id: `session:${session.id}`,
    label: title,
    description: [state, when, ...agents].join(' · '),
    tooltip: [
      title,
      [state, ...agents].join(' · '),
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
    ]),
    icon: lookUp(STATE_ICONS, session.state, STATE_ICONS.unknown, log),
    children: [],
  };
}
