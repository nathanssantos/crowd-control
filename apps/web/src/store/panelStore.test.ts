import { type DomainEvent, type LiveFrame, liveTextKey } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { envelopes, shopStarted } from '../testing/fixtures.ts';
import { createPanelStore } from './panelStore.ts';

function userSaid(messageId: string): DomainEvent {
  return {
    type: 'message.user',
    payload: { sessionId: 's1', messageId, requestId: null, text: messageId, attachments: [] },
  };
}

function idsOfSession(store: ReturnType<typeof createPanelStore>): string[] {
  return store.getState().sessionFeeds.s1?.transcript.items.map((item) => item.id) ?? [];
}

describe('panel store', () => {
  it('a live event that arrives while the history loads is applied after it', () => {
    const store = createPanelStore();
    const events = envelopes([...shopStarted, userSaid('m1'), userSaid('m2'), userSaid('m3')]);
    const [m1, m2, m3] = events.slice(2);
    if (!m1 || !m2 || !m3) throw new Error('fixture without the three messages');
    store.getState().beginSession('s1');
    store.getState().applyEvent(m3);
    store.getState().hydrateSession('s1', [m1, m2]);
    expect(idsOfSession(store)).toEqual(['m1', 'm2', 'm3']);
    expect(store.getState().sessionFeeds.s1?.status).toBe('ready');
  });

  it('a live event that the history already brought is applied once', () => {
    const store = createPanelStore();
    const events = envelopes([...shopStarted, userSaid('m1'), userSaid('m2')]);
    const [m1, m2] = events.slice(2);
    if (!m1 || !m2) throw new Error('fixture without the two messages');
    store.getState().beginSession('s1');
    store.getState().applyEvent(m2);
    store.getState().hydrateSession('s1', [m1, m2]);
    expect(idsOfSession(store)).toEqual(['m1', 'm2']);
  });

  it('a live event of a session that is open goes straight to its transcript', () => {
    const store = createPanelStore();
    store.getState().hydrateSession('s1', []);
    for (const event of envelopes([...shopStarted, userSaid('m1')])) {
      store.getState().applyEvent(event);
    }
    expect(idsOfSession(store)).toEqual(['m1']);
  });

  it('an event of a session nobody opened keeps no transcript', () => {
    const store = createPanelStore();
    for (const event of envelopes([...shopStarted, userSaid('m1')])) {
      store.getState().applyEvent(event);
    }
    expect(store.getState().sessionFeeds).toEqual({});
    expect(store.getState().workspace.sessions.s1?.preview).toBe('m1');
  });

  it('beginning a session that is already open keeps what it has', () => {
    const store = createPanelStore();
    const [m1] = envelopes([userSaid('m1')], 3);
    if (!m1) throw new Error('fixture without the message');
    store.getState().hydrateSession('s1', [m1]);
    store.getState().beginSession('s1');
    expect(idsOfSession(store)).toEqual(['m1']);
  });

  it('live text piles up per agent and leaves when the final message of that agent arrives', () => {
    const store = createPanelStore();
    const main = { sessionId: 's1', agentToolUseId: null, kind: 'text' } as const;
    const helper = { sessionId: 's1', agentToolUseId: 't1', kind: 'text' } as const;
    store.getState().applyLive({ live: 'text', ...main, text: 'Hel' }, 0);
    store.getState().applyLive({ live: 'text', ...main, text: 'lo' }, 0);
    store.getState().applyLive({ live: 'text', ...helper, text: 'Looking' }, 0);
    expect(store.getState().liveText).toEqual({
      [liveTextKey(main)]: 'Hello',
      [liveTextKey(helper)]: 'Looking',
    });
    const [finalMessage] = envelopes([
      {
        type: 'message.assistant',
        payload: { ...main, messageId: 'm1', text: 'Hello there' },
      },
    ]);
    if (!finalMessage) throw new Error('fixture without the message');
    store.getState().applyEvent(finalMessage);
    expect(store.getState().liveText).toEqual({ [liveTextKey(helper)]: 'Looking' });
  });

  it('the end of the turn clears the live text and the activity of that session only', () => {
    const store = createPanelStore();
    const thinking = (sessionId: string): LiveFrame => ({
      live: 'activity',
      sessionId,
      agentToolUseId: null,
      activity: { kind: 'thinking', tokens: 10 },
    });
    store.getState().applyLive(thinking('s1'), 0);
    store.getState().applyLive(thinking('s2'), 0);
    store
      .getState()
      .applyLive(
        { live: 'text', sessionId: 's1', agentToolUseId: 't1', kind: 'text', text: 'a' },
        0,
      );
    store
      .getState()
      .applyLive(
        { live: 'text', sessionId: 's2', agentToolUseId: null, kind: 'text', text: 'b' },
        0,
      );
    const [turnEnd] = envelopes([
      {
        type: 'turn.finished',
        payload: {
          sessionId: 's1',
          outcome: 'success',
          isError: false,
          result: '',
          costUsd: 0,
          durationMs: 0,
          turns: 1,
          inputTokens: 0,
          outputTokens: 0,
        },
      },
    ]);
    if (!turnEnd) throw new Error('fixture without the end of the turn');
    store.getState().applyEvent(turnEnd);
    expect(Object.keys(store.getState().activity)).toEqual(['s2']);
    expect(Object.values(store.getState().liveText)).toEqual(['b']);
  });

  it('the latest activity replaces the one before, and idle clears it', () => {
    const store = createPanelStore();
    const frame = (activity: Extract<LiveFrame, { live: 'activity' }>['activity']): LiveFrame => ({
      live: 'activity',
      sessionId: 's1',
      agentToolUseId: null,
      activity,
    });
    store.getState().applyLive(frame({ kind: 'requesting' }), 1000);
    store.getState().applyLive(frame({ kind: 'thinking', tokens: 10 }), 2000);
    store.getState().applyLive(frame({ kind: 'thinking', tokens: 90 }), 3000);
    expect(store.getState().activity.s1).toMatchObject({
      latest: { kind: 'thinking', tokens: 90 },
      since: 2000,
    });
    store
      .getState()
      .applyLive(
        frame({ kind: 'tool_progress', toolUseId: 't1', toolName: 'Bash', elapsedSeconds: 35 }),
        4000,
      );
    expect(store.getState().activity.s1?.toolSeconds).toEqual({ t1: 35 });
    store.getState().applyLive(frame({ kind: 'compacting', phase: 'started' }), 5000);
    store.getState().applyLive(frame({ kind: 'compacting', phase: 'finished' }), 6000);
    expect(store.getState().activity.s1?.latest).toBeNull();
    store.getState().applyLive(frame({ kind: 'idle' }), 7000);
    expect(store.getState().activity).toEqual({});
  });

  it('a session that stops working drops its activity', () => {
    const store = createPanelStore();
    store.getState().applyLive(
      {
        live: 'activity',
        sessionId: 's1',
        agentToolUseId: null,
        activity: { kind: 'requesting' },
      },
      0,
    );
    const [waiting] = envelopes([
      { type: 'session.state_changed', payload: { sessionId: 's1', state: 'waiting' } },
    ]);
    if (!waiting) throw new Error('fixture without the state change');
    store.getState().applyEvent(waiting);
    expect(store.getState().activity).toEqual({});
  });
});
