import { emptyWorkspace } from '@crowd-control/core';
import type { DomainEvent, EventEnvelope } from '@crowd-control/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient, EventStreamHandlers } from '../api/client.ts';
import { ApiError } from '../api/errors.ts';
import { envelopes, shopStarted } from '../testing/fixtures.ts';
import { startEventFeed } from './eventFeed.ts';
import { createPanelStore } from './panelStore.ts';

const RETRY_DELAY_MS = 500;

interface OpenedSocket {
  after: number;
  handlers: EventStreamHandlers;
  closed: boolean;
}

function turnThatCost(costUsd: number): DomainEvent {
  return {
    type: 'turn.finished',
    payload: {
      sessionId: 's1',
      outcome: 'success',
      isError: false,
      result: '',
      costUsd,
      durationMs: 1000,
      turns: 1,
      inputTokens: 10,
      outputTokens: 10,
    },
  };
}

function userSaid(messageId: string, text: string): DomainEvent {
  return {
    type: 'message.user',
    payload: { sessionId: 's1', messageId, requestId: null, text, attachments: [] },
  };
}

function connectedFeed(overrides: Partial<Pick<ApiClient, 'info' | 'workspace'>> = {}) {
  const sockets: OpenedSocket[] = [];
  const store = createPanelStore();
  const client: Pick<ApiClient, 'info' | 'workspace' | 'openEvents'> = {
    info: () => Promise.resolve({ protocolVersion: 1, claudeCodeVersion: null, lastEventId: 0 }),
    workspace: () => Promise.resolve(emptyWorkspace()),
    openEvents: (after, handlers) => {
      const socket: OpenedSocket = { after, handlers, closed: false };
      sockets.push(socket);
      return {
        close: () => {
          socket.closed = true;
        },
      };
    },
    ...overrides,
  };
  const stop = startEventFeed({ client, store, retryDelayMs: RETRY_DELAY_MS });
  const socketAt = (index: number): OpenedSocket => {
    const socket = sockets[index];
    if (!socket) throw new Error(`the feed opened no socket number ${index + 1}`);
    return socket;
  };
  const deliver = (socketIndex: number, events: EventEnvelope[]) => {
    for (const event of events) socketAt(socketIndex).handlers.onEvent(event);
  };
  return { sockets, store, stop, socketAt, deliver };
}

async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

async function dropAndReconnect(feed: ReturnType<typeof connectedFeed>, socketIndex: number) {
  feed.socketAt(socketIndex).handlers.onClose();
  await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);
}

describe('event feed of the panel', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('the first socket asks for the events after the loaded workspace', async () => {
    const feed = connectedFeed({
      workspace: () => Promise.resolve({ ...emptyWorkspace(), lastEventId: 41 }),
    });
    await settle();
    expect(feed.socketAt(0).after).toBe(41);
  });

  it('after a reconnect the socket asks for the events after the last one applied', async () => {
    const feed = connectedFeed();
    await settle();
    feed.deliver(0, envelopes([...shopStarted, userSaid('m1', 'first')]));
    await dropAndReconnect(feed, 0);
    expect(feed.sockets).toHaveLength(2);
    expect(feed.socketAt(1).after).toBe(3);
  });

  it('events replayed after a reconnect are applied once', async () => {
    const feed = connectedFeed();
    await settle();
    const events = envelopes([...shopStarted, turnThatCost(0.25), turnThatCost(0.5)]);
    feed.deliver(0, events.slice(0, 3));
    await dropAndReconnect(feed, 0);
    feed.deliver(1, events.slice(2));
    expect(feed.store.getState().workspace.sessions.s1?.costUsd).toBe(0.75);
    expect(feed.store.getState().workspace.lastEventId).toBe(4);
  });

  it('events that arrive after a reconnect are applied in the order they were sent', async () => {
    const feed = connectedFeed();
    await settle();
    feed.store.getState().hydrateSession('s1', []);
    const events = envelopes([
      ...shopStarted,
      userSaid('m1', 'first'),
      userSaid('m2', 'second'),
      userSaid('m3', 'third'),
    ]);
    feed.deliver(0, events.slice(0, 3));
    await dropAndReconnect(feed, 0);
    feed.deliver(1, events.slice(2));
    const transcript = feed.store.getState().sessionFeeds.s1?.transcript;
    expect(transcript?.items.map((item) => item.id)).toEqual(['m1', 'm2', 'm3']);
    expect(feed.store.getState().workspace.sessions.s1?.preview).toBe('third');
  });

  it('an event of a socket that was replaced is ignored', async () => {
    const feed = connectedFeed();
    await settle();
    await dropAndReconnect(feed, 0);
    feed.deliver(0, envelopes(shopStarted));
    expect(feed.store.getState().workspace.projects).toEqual({});
  });

  it('the panel is online once the socket opens and reconnecting once it drops', async () => {
    const feed = connectedFeed();
    await settle();
    feed.socketAt(0).handlers.onOpen();
    expect(feed.store.getState().connection).toBe('online');
    feed.socketAt(0).handlers.onClose();
    expect(feed.store.getState().connection).toBe('reconnecting');
  });

  it('a 401 at start marks the panel as signed out and opens no socket', async () => {
    const feed = connectedFeed({
      workspace: () => Promise.reject(new ApiError(401, 'unauthorized', 'no cookie')),
    });
    await settle();
    expect(feed.store.getState().connection).toBe('unauthorized');
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS * 3);
    expect(feed.sockets).toHaveLength(0);
  });

  it('a 401 while reconnecting marks the panel as signed out', async () => {
    let signedIn = true;
    const feed = connectedFeed({
      info: () =>
        signedIn
          ? Promise.resolve({ protocolVersion: 1, claudeCodeVersion: null, lastEventId: 0 })
          : Promise.reject(new ApiError(401, 'unauthorized', 'no cookie')),
    });
    await settle();
    signedIn = false;
    await dropAndReconnect(feed, 0);
    expect(feed.store.getState().connection).toBe('unauthorized');
    expect(feed.sockets).toHaveLength(1);
  });

  it('a service that does not answer at start is tried again until it does', async () => {
    let attempts = 0;
    const feed = connectedFeed({
      workspace: () => {
        attempts += 1;
        return attempts < 3
          ? Promise.reject(new TypeError('network down'))
          : Promise.resolve(emptyWorkspace());
      },
    });
    await settle();
    expect(feed.store.getState().connection).toBe('unreachable');
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS * 2);
    expect(feed.store.getState().workspaceLoaded).toBe(true);
    expect(feed.sockets).toHaveLength(1);
  });

  it('a service that is still down while reconnecting is tried again', async () => {
    let reachable = false;
    const feed = connectedFeed({
      info: () =>
        reachable
          ? Promise.resolve({ protocolVersion: 1, claudeCodeVersion: null, lastEventId: 0 })
          : Promise.reject(new TypeError('network down')),
    });
    await settle();
    await dropAndReconnect(feed, 0);
    expect(feed.sockets).toHaveLength(1);
    reachable = true;
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);
    expect(feed.sockets).toHaveLength(2);
  });

  it('stopping the feed closes the socket and cancels the reconnect', async () => {
    const feed = connectedFeed();
    await settle();
    feed.stop();
    expect(feed.socketAt(0).closed).toBe(true);
    feed.socketAt(0).handlers.onClose();
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS * 2);
    expect(feed.sockets).toHaveLength(1);
  });

  it('a feed stopped before the workspace loads opens no socket', async () => {
    const feed = connectedFeed();
    feed.stop();
    await settle();
    expect(feed.sockets).toHaveLength(0);
    expect(feed.store.getState().workspaceLoaded).toBe(false);
  });
});
