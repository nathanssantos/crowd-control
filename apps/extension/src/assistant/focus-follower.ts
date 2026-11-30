import type { WorkspaceState } from '@crowd-control/core';
import type { ParentOf } from '../terminals/process-chain.ts';
import {
  type FocusedSession,
  type FocusedTerminal,
  sameFocus,
  sessionOfTerminal,
} from './focused-session.ts';

export const FOCUS_SETTLE_MS = 150;

export interface FocusFollowerOptions {
  focusedTerminal: () => Promise<FocusedTerminal | null>;
  workspace: () => Pick<WorkspaceState, 'terminals' | 'projects'> | null;
  parents: () => Promise<ParentOf>;
  focusMoved: (session: FocusedSession | null) => void;
}

export interface FocusFollower {
  session: () => FocusedSession | null;
  settle: () => void;
  workspaceChanged: () => void;
  dispose: () => void;
}

interface Following {
  options: FocusFollowerOptions;
  session: FocusedSession | null;
  asked: number;
  seenSessions: ReadonlySet<string>;
  settling: NodeJS.Timeout | null;
}

async function follow(following: Following): Promise<void> {
  const { options } = following;
  following.asked += 1;
  const asked = following.asked;
  const workspace = options.workspace();
  const sessions = Object.values(workspace?.terminals ?? {});
  const terminal = await options.focusedTerminal();
  const parentOf = await options.parents();
  if (asked !== following.asked) return;
  following.seenSessions = new Set(sessions.map((session) => session.id));
  const found = sessionOfTerminal({
    terminal,
    sessions,
    projects: workspace?.projects ?? {},
    parentOf,
  });
  if (sameFocus(following.session, found)) return;
  following.session = found;
  options.focusMoved(found);
}

function settle(following: Following): void {
  if (following.settling !== null) clearTimeout(following.settling);
  following.settling = setTimeout(() => {
    following.settling = null;
    void follow(following);
  }, FOCUS_SETTLE_MS);
}

function changesTheFocus(following: Following): boolean {
  const sessionIds = Object.keys(following.options.workspace()?.terminals ?? {});
  if (sessionIds.some((sessionId) => !following.seenSessions.has(sessionId))) return true;
  const focused = following.session?.sessionId;
  return focused !== undefined && !sessionIds.includes(focused);
}

export function createFocusFollower(options: FocusFollowerOptions): FocusFollower {
  const following: Following = {
    options,
    session: null,
    asked: 0,
    seenSessions: new Set(),
    settling: null,
  };
  return {
    session: () => following.session,
    settle: () => {
      settle(following);
    },
    workspaceChanged: () => {
      if (following.settling === null && changesTheFocus(following)) settle(following);
    },
    dispose: () => {
      if (following.settling !== null) clearTimeout(following.settling);
      following.settling = null;
      following.asked += 1;
    },
  };
}
