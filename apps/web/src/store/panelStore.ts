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
  type EventPayload,
  type LiveFrame,
  liveTextKey,
  type SessionState,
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
  finalTextNotYetLive: Record<string, string>;
  activity: Record<string, SessionActivity>;
  setConnection: (connection: ConnectionStatus) => void;
  seedWorkspace: (workspace: WorkspaceState) => void;
  applyEvent: (event: EventEnvelope) => void;
  applyLive: (frame: LiveFrame, receivedAt: number) => void;
  beginSession: (sessionId: string) => void;
  hydrateSession: (sessionId: string, history: EventEnvelope[]) => void;
}

export type PanelStore = StoreApi<PanelState>;

type Live = Pick<PanelState, 'liveText' | 'finalTextNotYetLive' | 'activity'>;

function liveOf({ liveText, finalTextNotYetLive, activity }: PanelState): Live {
  return { liveText, finalTextNotYetLive, activity };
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

function afterTheDraft(finalText: string, draft: string): string {
  const start = finalText.startsWith(draft) ? 0 : finalText.lastIndexOf(draft);
  return start === -1 ? '' : finalText.slice(start + draft.length);
}

function liveAfterFinalMessage(live: Live, message: EventPayload<'message.assistant'>): Live {
  const key = liveTextKey(message);
  const draft = live.liveText[key] ?? '';
  const notYetLive = draft === '' ? message.text : afterTheDraft(message.text, draft);
  return {
    ...live,
    liveText: without(live.liveText, key),
    finalTextNotYetLive:
      notYetLive === ''
        ? without(live.finalTextNotYetLive, key)
        : { ...live.finalTextNotYetLive, [key]: notYetLive },
  };
}

function newTextOf(arrived: string, notYetLive: string): string {
  if (notYetLive === '') return arrived;
  if (notYetLive.endsWith(arrived) || arrived.endsWith(notYetLive)) return '';
  return arrived.startsWith(notYetLive) ? arrived.slice(notYetLive.length) : arrived;
}

const STATES_THAT_WRITE: readonly SessionState[] = ['working', 'waiting'];

function canStillWrite(workspace: WorkspaceState, sessionId: string): boolean {
  const session = workspace.sessions[sessionId];
  return session === undefined || STATES_THAT_WRITE.includes(session.state);
}

function liveAfterStateChange(
  live: Live,
  { sessionId, state }: EventPayload<'session.state_changed'>,
): Live {
  if (state === 'working') return live;
  const activity = without(live.activity, sessionId);
  if (STATES_THAT_WRITE.includes(state)) return { ...live, activity };
  return {
    liveText: withoutSessionText(live.liveText, sessionId),
    finalTextNotYetLive: withoutSessionText(live.finalTextNotYetLive, sessionId),
    activity,
  };
}

function liveAfterEvent(live: Live, event: EventEnvelope): Live {
  switch (event.type) {
    case 'message.assistant':
      return liveAfterFinalMessage(live, event.payload);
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
        ...live,
        liveText: withoutSessionText(live.liveText, event.payload.sessionId),
        activity: without(live.activity, event.payload.sessionId),
      };
    case 'session.state_changed':
      return liveAfterStateChange(live, event.payload);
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
    const text = newTextOf(frame.text, live.finalTextNotYetLive[key] ?? '');
    const finalTextNotYetLive = without(live.finalTextNotYetLive, key);
    return text === ''
      ? { ...live, finalTextNotYetLive }
      : {
          ...live,
          finalTextNotYetLive,
          liveText: { ...live.liveText, [key]: (live.liveText[key] ?? '') + text },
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
    finalTextNotYetLive: {},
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
      set((state) =>
        frame.live === 'text' && !canStillWrite(state.workspace, frame.sessionId)
          ? state
          : liveAfterFrame(liveOf(state), frame, receivedAt),
      );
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
