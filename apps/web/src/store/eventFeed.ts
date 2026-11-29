import type { ApiClient, EventStream } from '../api/client.ts';
import { isUnauthorized } from '../api/errors.ts';
import type { PanelStore } from './panelStore.ts';

const RETRY_DELAY_MS = 2000;

export interface EventFeedOptions {
  client: Pick<ApiClient, 'info' | 'workspace' | 'openEvents'>;
  store: PanelStore;
  retryDelayMs?: number;
}

interface Feed {
  client: EventFeedOptions['client'];
  store: PanelStore;
  retryDelayMs: number;
  stopped: boolean;
  stream: EventStream | null;
  retryTimer: ReturnType<typeof setTimeout> | null;
}

type Attempt = (feed: Feed) => Promise<void>;

function retryLater(feed: Feed, attempt: Attempt): void {
  feed.retryTimer = setTimeout(() => {
    void attempt(feed);
  }, feed.retryDelayMs);
}

function giveUpOrRetry(feed: Feed, { error, attempt }: { error: unknown; attempt: Attempt }): void {
  if (feed.stopped) return;
  if (isUnauthorized(error)) {
    feed.store.getState().setConnection('unauthorized');
    return;
  }
  retryLater(feed, attempt);
}

function listen(feed: Feed): void {
  const { store } = feed;
  const opened: EventStream = feed.client.openEvents(store.getState().workspace.lastEventId, {
    onOpen: () => {
      if (feed.stream === opened) store.getState().setConnection('online');
    },
    onEvent: (event) => {
      if (feed.stream === opened) store.getState().applyEvent(event);
    },
    onClose: () => {
      if (feed.stopped || feed.stream !== opened) return;
      feed.stream = null;
      store.getState().setConnection('reconnecting');
      retryLater(feed, reconnect);
    },
  });
  feed.stream = opened;
}

async function reconnect(feed: Feed): Promise<void> {
  try {
    await feed.client.info();
  } catch (error) {
    giveUpOrRetry(feed, { error, attempt: reconnect });
    return;
  }
  if (!feed.stopped) listen(feed);
}

async function bootstrap(feed: Feed): Promise<void> {
  try {
    const workspace = await feed.client.workspace();
    if (feed.stopped) return;
    feed.store.getState().seedWorkspace(workspace);
    listen(feed);
  } catch (error) {
    if (!feed.stopped && !isUnauthorized(error)) feed.store.getState().setConnection('unreachable');
    giveUpOrRetry(feed, { error, attempt: bootstrap });
  }
}

export function startEventFeed({
  client,
  store,
  retryDelayMs = RETRY_DELAY_MS,
}: EventFeedOptions): () => void {
  const feed: Feed = {
    client,
    store,
    retryDelayMs,
    stopped: false,
    stream: null,
    retryTimer: null,
  };
  void bootstrap(feed);
  return () => {
    feed.stopped = true;
    if (feed.retryTimer !== null) clearTimeout(feed.retryTimer);
    feed.stream?.close();
    feed.stream = null;
  };
}
