import type { TranscriptState } from '@crowd-control/core';
import { useQuery } from '@tanstack/react-query';
import { useApiClient, usePanelStore, usePanelStoreApi } from '../../panelContext.ts';

export interface SessionTranscript {
  transcript: TranscriptState | null;
  settled: boolean;
  error: unknown;
  failed: boolean;
  retry: () => void;
}

export function useSessionTranscript(sessionId: string): SessionTranscript {
  const client = useApiClient();
  const store = usePanelStoreApi();
  const history = useQuery({
    queryKey: ['session-events', sessionId],
    queryFn: async () => {
      store.getState().beginSession(sessionId);
      const events = await client.sessionEvents(sessionId);
      store.getState().hydrateSession(sessionId, events);
      return events.length;
    },
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: Number.POSITIVE_INFINITY,
  });
  const feed = usePanelStore((state) => state.sessionFeeds[sessionId]);
  return {
    transcript: feed?.status === 'ready' ? feed.transcript : null,
    settled: !history.isPending,
    error: history.error,
    failed: history.isError,
    retry: () => {
      void history.refetch();
    },
  };
}
