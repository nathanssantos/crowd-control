import type { WorkspaceState } from '@crowd-control/core';
import type { TerminalSession } from '@crowd-control/protocol';
import { runsInTheEditor } from '../terminals/match.ts';
import { TEXTS } from '../views/labels.ts';

const TERMINAL_PLACE = 'terminal';

export interface Recording<Handle> {
  terminal: Handle;
  sessionId: string | null;
  title: string;
  place: string;
  startedAt: string;
}

type RecordingWorkspace = Pick<WorkspaceState, 'projects' | 'terminals'>;

export function recordingOf<Handle>(options: {
  terminal: Handle;
  session: TerminalSession | null;
  workspace: RecordingWorkspace | null;
  now: Date;
}): Recording<Handle> {
  const { terminal, session, workspace, now } = options;
  const project =
    session?.projectId === null || session?.projectId === undefined
      ? undefined
      : workspace?.projects[session.projectId];
  return {
    terminal,
    sessionId: session?.id ?? null,
    title: session ? (session.title ?? TEXTS.untitledSession) : TERMINAL_PLACE,
    place: project?.name ?? TERMINAL_PLACE,
    startedAt: now.toISOString(),
  };
}

export interface RecordingStatus {
  text: string;
  accessibleName: string;
  tooltip: string;
}

export function recordingStatus<Handle>(
  recording: Recording<Handle> | null,
): RecordingStatus | null {
  if (recording === null) return null;
  const target =
    recording.sessionId === null
      ? `no ${TERMINAL_PLACE}`
      : `para a sessão ${recording.title}, em ${recording.place}`;
  return {
    text: `● Gravando · ${recording.place}`,
    accessibleName: `Gravando ${target}. Clique para parar.`,
    tooltip: `Gravando ${target}.\nO texto entra no terminal sem Enter: confira e envie você.\nClique para parar.`,
  };
}

export function speakable(session: TerminalSession): boolean {
  return runsInTheEditor(session);
}

export function sessionInTerminal(options: {
  terminalProcessId: number | null;
  workspace: RecordingWorkspace | null;
  chainOf: (pid: number) => readonly number[];
}): TerminalSession | null {
  const { terminalProcessId, workspace, chainOf } = options;
  if (terminalProcessId === null || workspace === null) return null;
  const inside = Object.values(workspace.terminals)
    .flatMap((session) => (typeof session.pid === 'number' ? [{ session, pid: session.pid }] : []))
    .filter(({ pid }) => chainOf(pid).includes(terminalProcessId))
    .map(({ session }) => session)
    .sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
  return inside[0] ?? null;
}
