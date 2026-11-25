import {
  applyToTranscript,
  applyToWorkspace,
  emptyTranscript,
  emptyWorkspace,
  type TranscriptState,
  type WorkspaceState,
} from '@crowd-control/core';
import {
  type EngineActivity,
  type EventEnvelope,
  type LiveFrame,
  liveTextKey,
} from '@crowd-control/protocol';
import { createStore, type StoreApi } from 'zustand/vanilla';

export type ConnectionStatus =
  'connecting' | 'online' | 'reconnecting' | 'unauthorized' | 'unreachable';

export interface SessionFeed {
  status: 'loading' | 'ready';
  transcript: TranscriptState;
  pending: EventEnvelope[];
}

export type OngoingActivity = Exclude<EngineActivity, { kind: 'idle' }>;

export interface SessionActivity {
  latest: OngoingActivity | null;
  since: number;
  toolSeconds: Record<string, number>;
}

export interface PanelState {
  connection: ConnectionStatus;
  workspaceLoaded: boolean;
  workspace: WorkspaceState;
  sessionFeeds: Record<string, SessionFeed>;
  liveText: Record<string, string>;
  activity: Record<string, SessionActivity>;
  setConnection: (connection: ConnectionStatus) => void;
  seedWorkspace: (workspace: WorkspaceState) => void;
  applyEvent: (event: EventEnvelope) => void;
  applyLive: (frame: LiveFrame, receivedAt: number) => void;
  beginSession: (sessionId: string) => void;
  hydrateSession: (sessionId: string, history: EventEnvelope[]) => void;
}

export type PanelStore = StoreApi<PanelState>;

type Live = Pick<PanelState, 'liveText' | 'activity'>;

function liveOf({ liveText, activity }: PanelState): Live {
  return { liveText, activity };
}

function without<Value>(record: Record<string, Value>, key: string): Record<string, Value> {
  if (!(key in record)) return record;
  const { [key]: _dropped, ...rest } = record;
  return rest;
}

function withoutSessionText(liveText: Record<string, string>, sessionId: string) {
  const prefix = liveTextKey({ sessionId, agentToolUseId: null, kind: 'text' }).split('\u0000')[0];
  const kept = Object.entries(liveText).filter(([key]) => key.split('\u0000')[0] !== prefix);
  return kept.length === Object.keys(liveText).length ? liveText : Object.fromEntries(kept);
}

function liveAfterEvent(live: Live, event: EventEnvelope): Live {
  switch (event.type) {
    case 'message.assistant':
      return { ...live, liveText: without(live.liveText, liveTextKey(event.payload)) };
    case 'tool.finished': {
      const current = live.activity[event.payload.sessionId];
      const finishedTool =
        current?.latest?.kind === 'tool_progress' &&
        current.latest.toolUseId === event.payload.toolUseId;
      return finishedTool
        ? {
            ...live,
            activity: { ...live.activity, [event.payload.sessionId]: { ...current, latest: null } },
          }
        : live;
    }
    case 'turn.finished':
      return {
        liveText: withoutSessionText(live.liveText, event.payload.sessionId),
        activity: without(live.activity, event.payload.sessionId),
      };
    case 'session.state_changed':
      return event.payload.state === 'working'
        ? live
        : { ...live, activity: without(live.activity, event.payload.sessionId) };
    default:
      return live;
  }
}

function hasEnded(activity: OngoingActivity): boolean {
  if (activity.kind === 'compacting') return activity.phase !== 'started';
  return activity.kind === 'hook' && activity.phase === 'finished';
}

function liveAfterFrame(live: Live, frame: LiveFrame, receivedAt: number): Live {
  if (frame.live === 'text') {
    const key = liveTextKey(frame);
    return {
      ...live,
      liveText: { ...live.liveText, [key]: (live.liveText[key] ?? '') + frame.text },
    };
  }
  const { activity, sessionId } = frame;
  if (activity.kind === 'idle') return { ...live, activity: without(live.activity, sessionId) };
  const current = live.activity[sessionId];
  const continues = current?.latest?.kind === activity.kind;
  const next: SessionActivity = {
    latest: hasEnded(activity) ? null : activity,
    since: continues ? current.since : receivedAt,
    toolSeconds:
      activity.kind === 'tool_progress'
        ? { ...current?.toolSeconds, [activity.toolUseId]: activity.elapsedSeconds }
        : (current?.toolSeconds ?? {}),
  };
  return { ...live, activity: { ...live.activity, [sessionId]: next } };
}

export function createPanelStore(): PanelStore {
  return createStore<PanelState>()((set) => ({
    connection: 'connecting',
    workspaceLoaded: false,
    workspace: emptyWorkspace(),
    sessionFeeds: {},
    liveText: {},
    activity: {},
    setConnection: (connection) => {
      set({ connection });
    },
    seedWorkspace: (workspace) => {
      set({ workspace, workspaceLoaded: true });
    },
    applyEvent: (event) => {
      set((state) => ({
        workspace:
          event.id > state.workspace.lastEventId
            ? applyToWorkspace(state.workspace, event)
            : state.workspace,
        sessionFeeds: feedsAfter(state.sessionFeeds, event),
        ...liveAfterEvent(liveOf(state), event),
      }));
    },
    applyLive: (frame, receivedAt) => {
      set((state) => liveAfterFrame(liveOf(state), frame, receivedAt));
    },
    beginSession: (sessionId) => {
      set((state) => {
        if (state.sessionFeeds[sessionId]) return state;
        const feed: SessionFeed = {
          status: 'loading',
          transcript: emptyTranscript(sessionId),
          pending: [],
        };
        return { sessionFeeds: { ...state.sessionFeeds, [sessionId]: feed } };
      });
    },
    hydrateSession: (sessionId, history) => {
      set((state) => {
        const current = state.sessionFeeds[sessionId];
        const transcript = [...history, ...(current?.pending ?? [])].reduce(
          applyToTranscript,
          current?.transcript ?? emptyTranscript(sessionId),
        );
        const feed: SessionFeed = { status: 'ready', transcript, pending: [] };
        return { sessionFeeds: { ...state.sessionFeeds, [sessionId]: feed } };
      });
    },
  }));
}

function sessionIdOf(event: EventEnvelope): string | null {
  return 'sessionId' in event.payload ? event.payload.sessionId : null;
}

function feedsAfter(
  feeds: Record<string, SessionFeed>,
  event: EventEnvelope,
): Record<string, SessionFeed> {
  const sessionId = sessionIdOf(event);
  const feed = sessionId === null ? undefined : feeds[sessionId];
  if (sessionId === null || !feed) return feeds;
  if (feed.status === 'loading') {
    return { ...feeds, [sessionId]: { ...feed, pending: [...feed.pending, event] } };
  }
  const transcript = applyToTranscript(feed.transcript, event);
  return transcript === feed.transcript
    ? feeds
    : { ...feeds, [sessionId]: { ...feed, transcript } };
}
