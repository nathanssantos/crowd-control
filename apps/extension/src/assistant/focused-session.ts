import { resolve } from 'node:path';
import type { Project, TerminalSession } from '@crowd-control/protocol';
import { runsInTheEditor } from '../terminals/match.ts';
import { type ParentOf, processChain } from '../terminals/process-chain.ts';

export interface FocusedTerminal {
  processId: number | null;
  cwd: string | null;
}

export interface FocusedSession {
  sessionId: string;
  folder: string;
}

export interface WindowFront {
  folders: string[];
  sessionId: string | null;
}

function newestFirst(left: TerminalSession, right: TerminalSession): number {
  return right.lastActivityAt.localeCompare(left.lastActivityAt);
}

function runsInTerminal(
  session: TerminalSession,
  { terminal, parentOf }: { terminal: FocusedTerminal; parentOf: ParentOf },
): boolean {
  const pid = session.pid ?? null;
  if (pid !== null) {
    return terminal.processId !== null && processChain(pid, parentOf).includes(terminal.processId);
  }
  return terminal.cwd !== null && resolve(terminal.cwd) === resolve(session.directory);
}

export type ProjectPaths = Readonly<Record<string, Pick<Project, 'path'>>>;

function folderOfSession(session: TerminalSession, projects: ProjectPaths): string {
  const project = session.projectId === null ? undefined : projects[session.projectId];
  return project?.path ?? session.directory;
}

export function sessionOfTerminal(focus: {
  terminal: FocusedTerminal | null;
  sessions: readonly TerminalSession[];
  projects: ProjectPaths;
  parentOf: ParentOf;
}): FocusedSession | null {
  const { terminal, sessions, parentOf } = focus;
  if (terminal === null) return null;
  const found = sessions
    .filter(runsInTheEditor)
    .sort(newestFirst)
    .find((session) => runsInTerminal(session, { terminal, parentOf }));
  if (found === undefined) return null;
  return { sessionId: found.id, folder: folderOfSession(found, focus.projects) };
}

export function sameFocus(left: FocusedSession | null, right: FocusedSession | null): boolean {
  return left?.sessionId === right?.sessionId && left?.folder === right?.folder;
}

export function faceFolderOf(window: {
  windowFolder: string | null;
  focusedSession: FocusedSession | null;
}): string | null {
  return window.focusedSession?.folder ?? window.windowFolder;
}

export function windowFrontOf(window: {
  workspaceFolders: readonly string[];
  focusedSession: FocusedSession | null;
}): WindowFront {
  const { focusedSession } = window;
  if (focusedSession === null) return { folders: [...window.workspaceFolders], sessionId: null };
  return { folders: [focusedSession.folder], sessionId: focusedSession.sessionId };
}
