import type { ApiClient, EventStream } from '../api/client.ts';
import { isUnauthorized } from '../api/errors.ts';
import type { PanelStore } from './panelStore.ts';

const RETRY_DELAY_MS = 2000;

export interface EventFeedOptions {
  client: Pick<ApiClient, 'info' | 'workspace' | 'openEvents'>;
  store: PanelStore;
  retryDelayMs?: number;
}

export function startEventFeed({
  client,
  store,
  retryDelayMs = RETRY_DELAY_MS,
}: EventFeedOptions): () => void {
  let stopped = false;
  let stream: EventStream | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  function retryLater(attempt: () => Promise<void>): void {
    retryTimer = setTimeout(() => {
      void attempt();
    }, retryDelayMs);
  }

  function giveUpOrRetry(error: unknown, attempt: () => Promise<void>): void {
    if (stopped) return;
    if (isUnauthorized(error)) {
      store.getState().setConnection('unauthorized');
      return;
    }
    retryLater(attempt);
  }

  function listen(): void {
    const opened: EventStream = client.openEvents(store.getState().workspace.lastEventId, {
      onOpen: () => {
        if (stream === opened) store.getState().setConnection('online');
      },
      onEvent: (event) => {
        if (stream === opened) store.getState().applyEvent(event);
      },
      onLive: (frame) => {
        if (stream === opened) store.getState().applyLive(frame, Date.now());
      },
      onClose: () => {
        if (stopped || stream !== opened) return;
        stream = null;
        store.getState().setConnection('reconnecting');
        retryLater(reconnect);
      },
    });
    stream = opened;
  }

  async function reconnect(): Promise<void> {
    try {
      await client.info();
    } catch (error) {
      giveUpOrRetry(error, reconnect);
      return;
    }
    if (!stopped) listen();
  }

  async function bootstrap(): Promise<void> {
    try {
      const workspace = await client.workspace();
      if (stopped) return;
      store.getState().seedWorkspace(workspace);
      listen();
    } catch (error) {
      if (!stopped && !isUnauthorized(error)) store.getState().setConnection('unreachable');
      giveUpOrRetry(error, bootstrap);
    }
  }

  void bootstrap();

  return () => {
    stopped = true;
    if (retryTimer !== null) clearTimeout(retryTimer);
    stream?.close();
    stream = null;
  };
}
